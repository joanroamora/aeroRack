"""Mission orchestration and replay. Evaluation is the only truth-aware scoring step."""

from collections import Counter
from dataclasses import asdict, dataclass

from backend.application.routes import MissionPlanner
from backend.application.stock import Adjustment
from backend.domain.fleet import State
from backend.domain.inspection import LabelReader, SyntheticCamera, reconcile
from backend.domain.inventory import StockError, WMSRecord


@dataclass(frozen=True, slots=True)
class Economics:
    manual_hour: float = 10
    positions_hour: float = 60
    operator_hour: float = 15
    electricity_kwh: float = 0.2
    fixed: float = 0
    tariff: float = 1
    missions_year: int = 100
    life_years: int = 3


def metrics(planner, latest, truth, costs, task_checks):
    n = len(latest)
    positives = {k for k, r in latest.items() if r["finding"] not in ("match", "unreadable")}
    actual = set(latest) & truth.keys()
    tp = len(actual & positives)
    fp = len(positives - actual)
    fn = len(actual - positives)
    unreadable = sum(r["finding"] == "unreadable" for r in latest.values())
    # An exact read requires the expected physical identity, SKU and count, even for empty slots.
    exact = sum(r["exact"] for r in latest.values())
    drones = []
    assignments = Counter()
    for event in planner.events:
        if (
            event["state"] == State.PROCESSING
            and event.get("reading") is not None
            and event["reading"] < n
        ):
            assignments[event["drone"]] += 1
    gate_checks = sum(c["task"] == "gate_verification" for c in task_checks)
    aisle_patrols = sum(c["task"] == "aisle_patrol" for c in task_checks)
    for d in planner.active:
        drones.append(
            dict(
                id=d.id,
                model_id=d.model_id,
                station=d.station.id,
                visits=planner.visits[d.id],
                assigned=assignments[d.id],
                flight_s=d.flight_s,
                charge_s=d.charge_s,
                wait_s=d.wait_s,
                consumed_wh=d.battery.consumed_wh,
                charged_wh=d.battery.charged_wh,
                remaining_pct=d.battery.percent,
                utilization=d.flight_s / planner.clock.now,
                health=d.health_report(),
            )
        )
    hours = planner.clock.now / 3600
    wh = sum(d["consumed_wh"] for d in drones)
    prices = [d.profile.price_usd for d in planner.active]
    capex = sum(prices) if None not in prices else None
    operating = hours * costs.operator_hour + wh / 1000 * costs.electricity_kwh + costs.fixed
    manual_hours = n / costs.positions_hour
    manual = manual_hours * costs.manual_hour
    revenue = n * costs.tariff
    annual = (revenue - operating) * costs.missions_year
    full_cost = (
        operating + capex / (costs.life_years * costs.missions_year) if capex is not None else None
    )
    return dict(
        positions=n,
        readable=n - unreadable,
        unreadable=unreadable,
        gate_checks=gate_checks,
        aisle_patrols=aisle_patrols,
        duration_s=planner.clock.now,
        positions_hour=n / hours,
        consumed_wh=wh,
        charge_s=sum(d["charge_s"] for d in drones),
        utilization=sum(d["utilization"] for d in drones) / len(drones),
        accuracy=exact / n,
        detected=len(positives),
        tp=tp,
        fp=fp,
        fn=fn,
        precision=tp / (tp + fp) if tp + fp else None,
        recall=tp / (tp + fn) if tp + fn else None,
        drones=drones,
        manual_s=manual_hours * 3600,
        manual_usd=manual,
        operating_usd=operating,
        unit_usd=operating / n,
        revenue_usd=revenue,
        capex_usd=capex,
        full_cost_usd=full_cost,
        break_even_usd=full_cost / n if full_cost is not None else None,
        manual_unit_usd=manual / n,
        customer_savings_usd=manual - revenue,
        annual_margin_usd=annual,
        roi_year1=(annual - capex) / capex if capex else None,
        payback_months=12 * capex / annual if capex and annual > 0 else None,
    )


def inspect(
    plan,
    ledger,
    units,
    locations,
    rechecks,
    seed,
    sensor,
    costs,
    include_gates=False,
    include_patrol=False,
):
    planner = MissionPlanner(plan, units)
    events = planner.run(locations, include_gates=include_gates, include_patrol=include_patrol)
    for loc in rechecks:
        if loc not in locations:
            raise StockError("targets")
        planner.run([loc])
    camera = SyntheticCamera(ledger.physical, ledger.catalog, seed, sensor)
    reader = LabelReader(ledger.catalog)
    registered = {v.barcode: k for k, v in ledger.wms.slots.items()}
    attempts = Counter()
    readings = []
    task_checks = []
    latest = {}
    for event in events:
        if event["state"] != State.PROCESSING:
            continue
        key = event["location"]
        if event["task"] != "rack_inspection":
            task_checks.append(
                dict(
                    location=key,
                    task=event["task"],
                    drone=event["drone"],
                    seq=event["seq"],
                    at_s=event["at_s"],
                )
            )
            continue
        attempts[key] += 1
        evidence = camera.capture(key, attempts[key])
        observed = reader.decode(evidence)
        expected = ledger.wms.slots.get(key)
        elsewhere = registered.get(observed.barcode) if observed else None
        if elsewhere == key:
            elsewhere = None
        finding = reconcile(observed, expected, evidence.scene, elsewhere)
        event["reading"] = len(readings)
        result = dict(
            location=key,
            level=event["target_level"],
            drone=event["drone"],
            seq=event["seq"],
            at_s=event["at_s"],
            attempt=attempts[key],
            evidence=asdict(evidence),
            observed=asdict(observed) if observed else None,
            expected=asdict(expected) if expected else None,
            elsewhere=elsewhere,
            finding=finding,
        )
        readings.append(result)
        latest[key] = result
    # Never feed evaluation labels back into a route, reading, finding or correction.
    evaluated = {}
    for k, r in latest.items():
        actual = ledger.physical.slots.get(k)
        exact = r["finding"] != "unreadable" and r["observed"] == (
            asdict(actual) if actual else None
        )
        evaluated[k] = dict(r, exact=exact)
    return dict(
        version=1,
        simulated=True,
        wms_revision=ledger.wms.revision,
        events=events,
        observations=readings,
        task_checks=task_checks,
        reservations=planner.reservations.intervals,
        report=metrics(planner, evaluated, ledger.differences(), costs, task_checks),
    )


def approve(ledger, result, locations):
    latest = {r["location"]: r for r in result["observations"]}
    changes = {}
    for loc in locations:
        row = latest.get(loc)
        if not row or row["finding"] in ("unreadable", "match") or loc in changes:
            raise StockError("approval", loc)
        changes[loc] = WMSRecord(**row["observed"]) if row["observed"] else None
    change = Adjustment(len(ledger.events), result["wms_revision"], True, changes)
    change.apply(ledger)
    return change

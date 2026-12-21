"""Published references kept separate from editable simulation settings."""

from backend.domain.fleet import FlightProfile, Hardware

CATALOG = (
    Hardware(
        id="eyesee",
        maker="Darwin Drones",
        model="EYESEE Drone",
        source="https://content.eyesee-drone.com/hubfs/SOLUTION%20DOCUMENTATION/DATASHEET/FR/fiche%20produit%20EYESEE.pdf?hsLang=fr-fr#page=2",
        inventory_source="https://www.eyesee-drone.com/inventory-drone/",
        dimensions_m=(0.590, 0.570, 0.146),
        mass_kg=1.6,
        camera_mp=5,
        published_wh=None,
        published_flight_min=18,
        published_charge_min=90,
        processor="Mini FC",
        defaults=FlightProfile(
            energy_wh=60, endurance_min=18, charge_min=90, speed_m_s=1.2, climb_m_s=0.5
        ),
    ),
    Hardware(
        id="matrice4e",
        maker="DJI",
        model="Matrice 4E",
        source="https://enterprise.dji.com/matrice-4-series/specs",
        inventory_source="https://www.youtube.com/watch?v=DHIZp_s58Kw",
        dimensions_m=(0.307, 0.3875, 0.1495),
        mass_kg=1.219,
        camera_mp=20,
        published_wh=99.5,
        published_flight_min=49,
        published_charge_min=None,
        processor=None,
        defaults=FlightProfile(
            energy_wh=99.5, endurance_min=30, charge_min=80, speed_m_s=1.6, climb_m_s=0.8
        ),
    ),
    Hardware(
        id="logis",
        maker="ModalAI",
        model="Starling 2 Logis",
        source="https://www.modalai.com/pages/gather-ai",
        inventory_source="https://gather.ai/news-and-insights/gather-ai-leverages-new-modalai-r-starling-2-logis-drones-for-greater-warehouse-and-inventory-data-capabilities-1",
        dimensions_m=None,
        mass_kg=None,
        camera_mp=None,
        published_wh=None,
        published_flight_min=None,
        published_charge_min=None,
        processor="VOXL 2",
        defaults=FlightProfile(
            energy_wh=45, endurance_min=24, charge_min=70, speed_m_s=1.4, climb_m_s=0.6
        ),
    ),
)

MODELS = {h.id: h for h in CATALOG}

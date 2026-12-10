"""Screen archived public observations for a site-specific F05 lower boundary."""
import argparse
from datetime import date, datetime, time, timedelta, timezone
import hashlib
import json
import math
from pathlib import Path
from zoneinfo import ZoneInfo

STATION = "03758"
SOURCE_SHA = "fe9365227b0059dd13010acd83d34ed47d0759c1f9da2f5208d3f89887259cb3"
WELL = "USGS-355944079013401"
START = date(2025, 8, 1)
END = date(2025, 10, 1)
BOX = [-79.16, 35.915, -79.02, 36.025]
FEET_TO_METERS = 0.3048


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def collection(path):
    data = json.loads(path.read_text())
    features = data["features"]
    if data.get("numberReturned") != len(features) or any(
        link["rel"] == "next" for link in data["links"]
    ):
        raise ValueError(f"Incomplete collection: {path.name}")
    return features


def distance_km(origin, target):
    lon1, lat1 = map(math.radians, origin)
    lon2, lat2 = map(math.radians, target)
    a = math.sin((lat2 - lat1) / 2) ** 2
    a += math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371.0088 * 2 * math.asin(math.sqrt(a))


def scan(directory):
    station_file = directory / "noaa-durham-2025.txt"
    if digest(station_file) != SOURCE_SHA:
        raise ValueError("NOAA input differs from frozen F05-029 source")
    row = station_file.read_text().splitlines()[0].split()
    if row[0] != STATION:
        raise ValueError("Unexpected NOAA monitoring station")
    coordinates = list(map(float, row[6:8]))
    sites = collection(directory / "site-wells.json")
    locations = {site["id"]: site for site in sites}
    if len(locations) != len(sites) or any(
        not (BOX[0] <= s["geometry"]["coordinates"][0] <= BOX[2]
             and BOX[1] <= s["geometry"]["coordinates"][1] <= BOX[3])
        or s["properties"]["site_type_code"] != "GW" for s in sites
    ):
        raise ValueError("Unexpected location, duplicate or out-of-bounds coordinates")

    metadata_files = sorted(directory.glob("*metadata-*.json"))
    expected_names = {
        f"{kind}-metadata-{code}.json"
        for kind in ["time-series", "field-measurements"]
        for code in ["72019", "72020", "62610"]
    }
    if {path.name for path in metadata_files} != expected_names:
        raise ValueError("Missing or unexpected USGS metadata input")
    overlapping = {}
    for path in metadata_files:
        candidates = collection(path)
        parameter_code = path.stem.rsplit("-", 1)[1]
        if any(x["properties"]["parameter_code"] != parameter_code for x in candidates):
            raise ValueError(f"Unexpected parameter: {path.name}")
        overlapping[path.name] = sorted({
            p["monitoring_location_id"] for candidate in candidates
            if (p := candidate["properties"])["begin"][:10] < END.isoformat()
            and p["end"][:10] >= START.isoformat()
        })

    daily = collection(directory / "daily-depth-72019.json")
    well = locations[WELL]
    selected = {}
    for feature in daily:
        p = feature["properties"]
        if (p["monitoring_location_id"], p["parameter_code"], p["statistic_id"],
            p["unit_of_measure"], p["approval_status"], p["qualifier"]) != (
            WELL, "72019", "00003", "ft", "Approved", None
        ):
            raise ValueError("Daily water level is not an unqualified approved value")
        observed_day = date.fromisoformat(p["time"])
        value = float(p["value"])
        if observed_day in selected or not math.isfinite(value) or not START <= observed_day <= END:
            raise ValueError("Duplicate, nonfinite, or out-of-window daily observation")
        if distance_km(well["geometry"]["coordinates"], feature["geometry"]["coordinates"]) > 0.001:
            raise ValueError("Observation and well coordinates differ")
        selected[observed_day] = value
    expected = {START + timedelta(days=i) for i in range((END - START).days)}
    if not expected <= selected.keys():
        raise ValueError("Daily coverage has gaps")
    depths = [selected[day] for day in sorted(expected)]
    eastern = ZoneInfo("America/New_York")
    last_utc = datetime.combine(END, time(), timezone.utc)
    full_days_inside_utc = sum(
        datetime.combine(day + timedelta(days=1), time(), eastern) <= last_utc
        for day in expected
    )

    rank = sorted((distance_km(coordinates, s["geometry"]["coordinates"]), s["id"])
                  for s in sites)
    return {
        "schema": "F05-boundary-screen-030",
        "noaa": {"station": STATION, "coordinates": coordinates, "sha256": SOURCE_SHA},
        "rectangleLonLat": BOX,
        "wellLocations": len(sites),
        "nearestCatalogWell": {"id": rank[0][1], "distanceKm": rank[0][0]},
        "periodOverlappingMetadata": overlapping,
        "dailyWell": {
            "id": WELL,
            "distanceKm": distance_km(coordinates, well["geometry"]["coordinates"]),
            "coordinates": well["geometry"]["coordinates"],
            "aquiferCode": well["properties"]["aquifer_code"],
            "constructedDepthFt": well["properties"]["well_constructed_depth"],
            "approvedDailyLabels": len(depths),
            "fullLocalDaysInsideF05UtcWindow": full_days_inside_utc,
            "depthBelowLandFt": [min(depths), max(depths)],
            "depthBelowLandM": [min(depths) * FEET_TO_METERS, max(depths) * FEET_TO_METERS],
        },
        "f05BoundaryEligible": False,
        "disposition": "Regional context only; no verified station-to-well hydraulic relation, colocated head or measured Ksat in these inputs.",
        "sha256": {p.name: digest(p) for p in [
            directory / "site-wells.json", directory / "daily-depth-72019.json", *metadata_files
        ]},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    print(json.dumps(scan(args.directory), indent=2))

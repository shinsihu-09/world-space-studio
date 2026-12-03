"""Match preserved MODIS inputs with official UMM records and score the four pairs."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import zipfile

COLLECTION_ID = "C2565791029-LPCLOUD"
COLLECTION = {"ShortName": "MOD17A2HGF", "Version": "061"}
ARCHIVE_SHA256 = "64a390a345e7a7a16e2854bd2ac43983f891c89cf6a6cde15e277d2c4f21deb9"
GEOMETRY = ("xllcorner", "yllcorner", "cellsize", "nrows", "ncols", "latitude", "longitude")
IDENTITY = ("modis_date", "calendar_date", "tile", "proc_date")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("reference_zip", type=Path)
    parser.add_argument("cmr_directory", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    assert hashlib.sha256(args.reference_zip.read_bytes()).hexdigest() == ARCHIVE_SHA256
    with zipfile.ZipFile(args.reference_zip) as archive:
        metadata = json.loads(archive.read("source-metadata.json"))
        inputs = {}
        for name in ("bands", "Gpp_500m", "Psn_QC_500m"):
            raw = archive.read(name + ".json")
            assert len(raw) == metadata[name]["bytes"]
            assert hashlib.sha256(raw).hexdigest() == metadata[name]["sha256"]
            inputs[name] = json.loads(raw)
        model = json.loads(archive.read("report.json"))

    gpp, qc = inputs["Gpp_500m"], inputs["Psn_QC_500m"]
    assert all(gpp[key] == qc[key] for key in GEOMETRY)
    assert int(gpp["nrows"]) == int(gpp["ncols"]) == 1
    assert abs(float(gpp["latitude"]) - 35.97) < 0.001
    assert abs(float(gpp["longitude"]) + 79.09) < 0.001
    bands = {row["band"]: row for row in inputs["bands"]["bands"]}
    assert gpp["scale"] == bands["Gpp_500m"]["scale_factor"] == "0.0001"
    assert bands["Gpp_500m"]["add_offset"] == "0"
    assert gpp["units"] == "kgC/m^2 in 8 days"
    assert model["days"] == 32 and model["steps"] == 46080 and model["deterministic"]
    dates = ["A2024217", "A2024225", "A2024233", "A2024241"]
    assert [row["modis_date"] for row in gpp["subset"]] == dates
    assert [row["modis_date"] for row in qc["subset"]] == dates
    assert [row["date"] for row in model["intervals"]] == dates
    collection = json.loads((args.cmr_directory / "bulk-cmr-collection.json").read_bytes())
    assert any(
        entry["id"] == COLLECTION_ID and entry["version_id"] == COLLECTION["Version"]
        for entry in collection["feed"]["entry"]
    )

    rows = []
    for i, (gpp_row, qc_row, interval) in enumerate(zip(gpp["subset"], qc["subset"], model["intervals"], strict=True)):
        assert all(gpp_row[key] == qc_row[key] for key in IDENTITY)
        assert gpp_row["band"] == "Gpp_500m" and qc_row["band"] == "Psn_QC_500m"
        assert len(gpp_row["data"]) == len(qc_row["data"]) == 1
        name = ".".join((COLLECTION["ShortName"], gpp_row["modis_date"], gpp_row["tile"], COLLECTION["Version"], gpp_row["proc_date"]))
        raw = (args.cmr_directory / f"bulk-cmr-granule-{i}.json").read_bytes()
        matches = [
            item for item in json.loads(raw)["items"]
            if item["umm"]["GranuleUR"] in (name, name + ".hdf")
            and item["meta"]["collection-concept-id"] == COLLECTION_ID
            and item["umm"]["CollectionReference"] == COLLECTION
        ]
        assert len(matches) == 1, name
        value, quality = gpp_row["data"][0], qc_row["data"][0]
        assert type(value) is int and 0 <= value <= 3000
        assert type(quality) is int and 0 <= quality <= 255 and quality & 1 == 0 and (quality >> 5) & 7 <= 1
        rows.append({
            "date": interval["date"], "granule": name, "conceptId": matches[0]["meta"]["concept-id"],
            "metadataSHA256": hashlib.sha256(raw).hexdigest(),
            "qc": quality, "satelliteGppKgCM2": value * 0.0001, "modelGppKgCM2": interval["modelGppKgCM2"],
        })
    errors = [row["modelGppKgCM2"] - row["satelliteGppKgCM2"] for row in rows]
    report = {
        "pairedCount": len(rows), "collectionConceptId": COLLECTION_ID,
        "maeKgCM2Per8Days": math.fsum(map(abs, errors)) / len(errors),
        "biasKgCM2Per8Days": math.fsum(errors) / len(errors),
        "rows": rows, "scope": "Four composites of one 500 m satellite-model pixel, compared with a modeled 1 m² column. No flux-tower truth or formal acceptance.",
    }
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    main()

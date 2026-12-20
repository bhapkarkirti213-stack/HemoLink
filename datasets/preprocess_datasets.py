"""Clean the raw blood-bank and hospital directories into processed CSV files."""

from __future__ import annotations

import argparse
import csv
import math
import re
import sys
from pathlib import Path
from typing import Callable

import xlrd


MISSING_VALUES = {"", "na", "n/a", "nan", "none", "null"}
WHITESPACE = re.compile(r"\s+")


def clean_value(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        if not math.isfinite(value):
            return ""
        text = str(int(value)) if value.is_integer() else str(value)
    else:
        text = str(value)
    text = WHITESPACE.sub(" ", text).strip()
    return "" if text.casefold() in MISSING_VALUES else text


def valid_coordinate(value: str, minimum: float, maximum: float) -> str:
    if not value:
        return ""
    try:
        number = float(value)
    except ValueError:
        return ""
    if not math.isfinite(number) or not minimum <= number <= maximum:
        return ""
    return format(number, ".15g")


def clean_coordinates(row: dict[str, str], headers: list[str]) -> bool:
    columns = {header.strip().casefold(): header for header in headers}
    latitude = columns.get("latitude")
    longitude = columns.get("longitude")
    coordinate_pair = columns.get("location_coordinates")

    if latitude and longitude:
        original_latitude = row[latitude]
        original_longitude = row[longitude]
        clean_latitude = valid_coordinate(original_latitude, -90, 90)
        clean_longitude = valid_coordinate(original_longitude, -180, 180)
        valid = bool(clean_latitude and clean_longitude)
        row[latitude] = clean_latitude if valid else ""
        row[longitude] = clean_longitude if valid else ""
        return bool(original_latitude or original_longitude) and not valid

    if coordinate_pair:
        original = row[coordinate_pair]
        if not original:
            return False
        parts = [part.strip() for part in original.split(",")]
        if len(parts) != 2:
            row[coordinate_pair] = ""
            return True
        latitude_value = valid_coordinate(parts[0], -90, 90)
        longitude_value = valid_coordinate(parts[1], -180, 180)
        if not latitude_value or not longitude_value:
            row[coordinate_pair] = ""
            return True
        row[coordinate_pair] = f"{latitude_value}, {longitude_value}"
    return False


def read_blood_banks(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    workbook = xlrd.open_workbook(str(path), on_demand=True)
    sheet = workbook.sheet_by_index(0)
    if sheet.nrows == 0:
        raise ValueError(f"Blood-bank workbook has no rows: {path}")
    headers = [clean_value(sheet.cell_value(0, column)) for column in range(sheet.ncols)]
    if not all(headers):
        raise ValueError(f"Blood-bank workbook contains an empty column name: {path}")
    rows = [
        {
            headers[column]: clean_value(sheet.cell_value(row_index, column))
            for column in range(sheet.ncols)
        }
        for row_index in range(1, sheet.nrows)
    ]
    return headers, rows


def read_hospitals(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if not reader.fieldnames:
            raise ValueError(f"Hospital CSV has no header: {path}")
        headers = reader.fieldnames
        rows = [
            {header: clean_value(row.get(header)) for header in headers}
            for row in reader
        ]
    return headers, rows


def write_clean_csv(
    path: Path, headers: list[str], rows: list[dict[str, str]]
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as destination:
        writer = csv.DictWriter(destination, fieldnames=headers, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def preprocess(
    name: str,
    source: Path,
    output: Path,
    reader: Callable[[Path], tuple[list[str], list[dict[str, str]]]],
) -> None:
    headers, rows = reader(source)
    invalid_coordinates = sum(clean_coordinates(row, headers) for row in rows)
    seen: set[tuple[str, ...]] = set()
    unique_rows = []
    for row in rows:
        key = tuple(row[header] for header in headers)
        if key not in seen:
            seen.add(key)
            unique_rows.append(row)
    write_clean_csv(output, headers, unique_rows)
    print(
        f"{name}: {source} -> {output} | "
        f"rows={len(rows)}, duplicates_removed={len(rows) - len(unique_rows)}, "
        f"invalid_coordinates_cleared={invalid_coordinates}"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--raw-dir", type=Path, default=Path(__file__).parent / "raw"
    )
    parser.add_argument(
        "--output-dir", type=Path, default=Path(__file__).parent / "processed"
    )
    parser.add_argument("--blood-bank-file", type=Path)
    parser.add_argument("--hospital-file", type=Path)
    args = parser.parse_args()

    blood_bank_source = args.blood_bank_file or (
        args.raw_dir / "Blood_bank_updated-sep_2015.xls"
    )
    hospital_source = args.hospital_file or (args.raw_dir / "hospital_directory.csv")

    try:
        xlrd.open_workbook(str(blood_bank_source), on_demand=True)
    except (OSError, xlrd.biffh.XLRDError) as error:
        fallback = Path(__file__).parent.parent / "Blood_bank_updated-sep_2015.xls"
        if args.blood_bank_file or not fallback.is_file():
            raise
        print(
            f"Warning: cannot read {blood_bank_source} ({error}); "
            f"using the readable repository copy {fallback}.",
            file=sys.stderr,
        )
        blood_bank_source = fallback

    preprocess(
        "Blood banks",
        blood_bank_source,
        args.output_dir / "blood_banks_cleaned.csv",
        read_blood_banks,
    )
    preprocess(
        "Hospitals",
        hospital_source,
        args.output_dir / "hospitals_cleaned.csv",
        read_hospitals,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Tests for scripts/validate_examples.py."""
import copy
import io
import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "scripts"))
import validate_examples as ve  # noqa: E402

INVALID = sorted((REPO / "tests" / "fixtures" / "invalid").glob("*.json"))


@pytest.fixture(scope="module")
def validator():
    return ve.make_validator()


def test_all_default_files_pass():
    buf = io.StringIO()
    assert ve.run(ve.discover(), out=buf) == 0, buf.getvalue()


def test_nine_invalid_fixtures_present():
    assert len(INVALID) == 9


@pytest.mark.parametrize("path", INVALID, ids=lambda p: p.stem)
def test_invalid_fixture_fails_for_exactly_its_rule(path, validator):
    kind, errors, _ = ve.check_file(path, validator)
    expected = path.with_suffix(".expected").read_text(encoding="utf-8").strip()
    assert len(errors) == 1, errors
    assert expected in errors[0]


def test_removing_side_from_foot_record_fails(validator):
    obj = json.loads((REPO / "examples" / "foot" / "foot_placements.json").read_text())
    rec = copy.deepcopy(obj["UNISEPPlacements"]["OMC_Heel_M4"])
    del rec["Side"]
    assert any("'Side' is a required property" in e for e in ve.check_placement(rec, validator))


def test_invalid_fixture_passing_makes_run_fail(tmp_path):
    good = REPO / "examples" / "thorax" / "thorax_v1_placement.json"
    assert ve.run([(good, False)], out=io.StringIO()) == 1


def test_vocabulary_consistency():
    assert ve.check_vocabulary_consistency(ve.load_schema()) == []


def test_precision_rules_match_nominal_levels():
    schema = ve.load_schema()
    assert ve.check_precision_consistency(schema) == []
    assert ve.schema_precision_levels(schema) == {
        "visual_estimate": 1, "tape_measure": 2, "caliper": 2,
        "digitizer_3d": 3, "optical_motion_capture": 3, "surface_scan_3d": 3}


@pytest.mark.parametrize("method,level,ok", [
    ("visual_estimate", 1, True), ("visual_estimate", 3, False),
    ("tape_measure", 2, True), ("caliper", 1, False),
    ("digitizer_3d", 3, True), ("template", 3, True), ("other", 1, True)])
def test_precision_level_must_match_method(validator, method, level, ok):
    rec = {"BodySegment": "Thigh", "Side": "right", "Coordinates": [50, 50, 50],
           "CoordinateUnits": "percent", "MeasurementMethod": method, "PrecisionLevel": level}
    if method == "other":
        rec["Description"] = "custom method"
    assert (ve.check_placement(rec, validator) == []) is ok


def test_precision_level_is_optional(validator):
    rec = {"BodySegment": "Head", "Coordinates": [50, 50, 50],
           "CoordinateUnits": "percent", "MeasurementMethod": "visual_estimate"}
    assert ve.check_placement(rec, validator) == []


def test_foot_file_validates_against_file_schema():
    obj = json.loads((REPO / "examples" / "foot" / "foot_placements.json").read_text())
    assert ve.check_placement(obj, ve.make_file_validator()) == []


def test_file_schema_allows_other_sidecar_keys():
    obj = json.loads((REPO / "examples" / "foot" / "foot_placements.json").read_text())
    obj["SamplingFrequency"] = 100
    assert ve.check_placement(obj, ve.make_file_validator()) == []


def test_file_schema_checks_records():
    obj = json.loads((REPO / "examples" / "foot" / "foot_placements.json").read_text())
    del obj["UNISEPPlacements"]["OMC_Heel_M4"]["Side"]
    errors = ve.check_placement(obj, ve.make_file_validator())
    assert errors == ["UNISEPPlacements/OMC_Heel_M4: 'Side' is a required property"]


def test_bids_minimal_non_coordsystem_files_excluded():
    for path, _ in ve.discover():
        if "bids_minimal" in path.parts:
            assert path.name.endswith("_coordsystem.json")

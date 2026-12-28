"""Shared cases: each saved program converts to exactly the Python beside it."""

import ast
from pathlib import Path

import pytest
from modblocks import CASES, convert

VALID = sorted((CASES / "valid").glob("*.blocks.json"))
EMPTY = sorted((CASES / "empty_slots").glob("*.blocks.json"))


def expected(path: Path) -> bytes:
    return path.with_name(path.name.replace(".blocks.json", ".py")).read_bytes()


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.name)
def test_valid_case(path: Path) -> None:
    result = convert(str(path))
    assert result.returncode == 0, result.stderr.decode()
    assert result.stdout == expected(path)
    ast.parse(result.stdout)


@pytest.mark.parametrize("path", EMPTY, ids=lambda p: p.name)
def test_empty_slots(path: Path) -> None:
    refused = convert(str(path))
    assert refused.returncode == 1
    assert refused.stdout == b""
    assert b"[empty_slot]" in refused.stderr

    allowed = convert(str(path), "--allow-empty")
    assert allowed.returncode == 0, allowed.stderr.decode()
    assert allowed.stdout == expected(path)
    ast.parse(allowed.stdout)


def test_output_file(tmp_path: Path) -> None:
    output = tmp_path / "lab_d.py"
    assert convert(str(CASES / "valid" / "lab_d.blocks.json"), "-o", str(output)).returncode == 0
    assert output.read_bytes() == expected(CASES / "valid" / "lab_d.blocks.json")


def test_wrong_usage() -> None:
    assert convert().returncode == 2
    assert convert("a.json", "b.json").returncode == 2


def test_unreadable_file(tmp_path: Path) -> None:
    broken = tmp_path / "broken.blocks.json"
    broken.write_text("{", encoding="utf-8")
    result = convert(str(broken))
    assert result.returncode == 1
    assert b"This is not a RACECAR Neo block program." in result.stderr
    assert convert(str(tmp_path / "missing.json")).returncode == 1

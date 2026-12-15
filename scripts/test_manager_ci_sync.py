#!/usr/bin/env python3
"""
CI sync: push Playwright results into LambdaTest Test Manager.

Reads a Playwright JSON report, maps each test's final outcome to the
LambdaTest Test Manager Test Case ID assigned to it (TEST_CASE_IDS below --
keep this in sync with TEST_CASE_IDS in ../lambdatest-setup.ts), finds the
matching instance in the current Test Manager test run, and:

  1. Updates each matched test run instance's status
     (PUT /test-run/instance/{instance_id})
  2. Sets the overall test run status
     (PUT /test-run/status/{test_run_id})

API reference:
  https://www.lambdatest.com/support/api-doc/test-manager/test-runs/

Required environment variables:
  LT_USERNAME      LambdaTest username
  LT_ACCESS_KEY    LambdaTest access key
  LT_PROJECT_ID    Test Manager project id (e.g. 01JBVQ5XA1CKB2TH3QSJ6KX2VE)

Optional environment variables:
  LT_TEST_RUN_ID           Use this test run instead of auto-selecting the
                           most recently created one for LT_PROJECT_ID.
  PLAYWRIGHT_JSON_REPORT   Path to the Playwright JSON report.
                           Default: test-results/results.json

Exit codes:
  0  Sync completed. This is independent of whether the tests themselves
     passed or failed -- this script's only job is to report status to
     Test Manager; the Playwright test step itself is what should gate
     the CI job (see the workflow's "Fail job if Playwright tests failed"
     step).
  1  Could not sync (bad credentials/project, no test run found, malformed
     report, network/API error).
"""

from __future__ import annotations

import base64
import json
import os
import sys
from typing import Any

import requests

BASE_API_URL = "https://test-manager-api.lambdatest.com/api/v1"
REQUEST_TIMEOUT_SECONDS = 30

# Keep in sync with TEST_CASE_IDS in ../lambdatest-setup.ts.
TEST_CASE_IDS: dict[str, str] = {
    "verify menu items": "TC-128168",
    "verify default global settings": "TC-128169",
    "verify default features": "TC-128174",
    "reset settings": "TC-128175",
    "download result": "TC-128176",
    "open svg": "TC-128177",
}

# Playwright result statuses -> Test Manager's allowed instance statuses.
STATUS_MAP: dict[str, str] = {
    "passed": "Passed",
    "skipped": "Skipped",
    "failed": "Failed",
    "timedOut": "Failed",
    "interrupted": "Failed",
}

# Test Manager tracks one instance per test case, not per browser/platform,
# but this suite runs every test across several LambdaTest projects
# (browser/OS combinations). Aggregate those per-project outcomes into a
# single status per test case: a failure anywhere outranks a skip, which
# outranks an all-green pass.
STATUS_PRIORITY: dict[str, int] = {"Passed": 0, "Skipped": 1, "Failed": 2}


def fail(message: str) -> None:
    """Print a GitHub Actions error annotation and exit non-zero."""
    print(f"::error::{message}", file=sys.stderr)
    sys.exit(1)


def get_auth_headers(username: str, access_key: str) -> dict[str, str]:
    token = base64.b64encode(f"{username}:{access_key}".encode("utf-8")).decode("utf-8")
    return {
        "accept": "application/json",
        "Authorization": f"Basic {token}",
        "Content-Type": "application/json",
    }


def get_current_test_run_id(project_id: str, headers: dict[str, str]) -> str:
    """Return the most recently created test run for the project."""
    url = f"{BASE_API_URL}/projects/{project_id}/test-runs"
    response = requests.get(
        url, headers=headers, params={"page": 1, "per_page": 20}, timeout=REQUEST_TIMEOUT_SECONDS
    )
    response.raise_for_status()
    runs = response.json().get("data", [])
    if not runs:
        fail(f"No test runs found for project {project_id}. Create one in Test Manager first.")

    newest = max(runs, key=lambda run: run.get("created_at", ""))
    print(f"Auto-selected test run: {newest.get('title')} ({newest['id']}, created {newest.get('created_at')})")
    return str(newest["id"])


def get_test_run_instances(test_run_id: str, headers: dict[str, str]) -> list[dict[str, Any]]:
    """Fetch every instance in the test run, across all pages."""
    instances: list[dict[str, Any]] = []
    page = 1
    while True:
        url = f"{BASE_API_URL}/test-run/instances/{test_run_id}"
        response = requests.get(
            url, headers=headers, params={"page": page, "per_page": 100}, timeout=REQUEST_TIMEOUT_SECONDS
        )
        response.raise_for_status()
        body = response.json().get("test_run_instances", {})
        instances.extend(body.get("data", []))

        pagination = body.get("pagination", {})
        last_page = pagination.get("last_page", page)
        if page >= last_page:
            break
        page += 1

    return instances


def flatten_playwright_results(report_path: str) -> dict[str, str]:
    """Return {test title: 'Passed'|'Failed'|'Skipped'} from a Playwright JSON report.

    The same test title can appear once per configured project (browser/OS
    combination); their outcomes are aggregated per STATUS_PRIORITY since
    Test Manager has a single instance per test case.
    """
    if not os.path.exists(report_path):
        fail(f"Playwright JSON report not found at {report_path}.")

    with open(report_path, "r", encoding="utf-8") as f:
        report = json.load(f)

    results: dict[str, str] = {}

    def record(title: str, status: str) -> None:
        current = results.get(title)
        if current is None or STATUS_PRIORITY[status] > STATUS_PRIORITY[current]:
            results[title] = status

    def walk_suite(suite: dict[str, Any]) -> None:
        for spec in suite.get("specs", []):
            title = spec.get("title", "")
            for test in spec.get("tests", []):
                test_results = test.get("results", [])
                if not test_results:
                    continue
                # Last retry is the final outcome for that project.
                raw_status = test_results[-1].get("status", "failed")
                record(title, STATUS_MAP.get(raw_status, "Failed"))
        for child_suite in suite.get("suites", []):
            walk_suite(child_suite)

    for suite in report.get("suites", []):
        walk_suite(suite)

    return results


def update_instance_status(instance_id: int, status: str, headers: dict[str, str]) -> bool:
    url = f"{BASE_API_URL}/test-run/instance/{instance_id}"
    response = requests.put(url, headers=headers, json={"status": status}, timeout=REQUEST_TIMEOUT_SECONDS)
    if response.status_code != 200:
        print(f"  [ERROR] instance {instance_id} -> {status} failed: {response.text}", file=sys.stderr)
        return False
    return True


def update_run_status(test_run_id: str, status: str, headers: dict[str, str]) -> bool:
    url = f"{BASE_API_URL}/test-run/status/{test_run_id}"
    response = requests.put(url, headers=headers, json={"status": status}, timeout=REQUEST_TIMEOUT_SECONDS)
    if response.status_code != 200:
        print(f"[ERROR] could not set run {test_run_id} status to {status}: {response.text}", file=sys.stderr)
        return False
    return True


def main() -> None:
    username = os.environ.get("LT_USERNAME", "").strip()
    access_key = os.environ.get("LT_ACCESS_KEY", "").strip()
    project_id = os.environ.get("LT_PROJECT_ID", "").strip()
    report_path = os.environ.get("PLAYWRIGHT_JSON_REPORT", "test-results/results.json")
    explicit_test_run_id = os.environ.get("LT_TEST_RUN_ID", "").strip()

    if not username or not access_key or not project_id:
        fail("LT_USERNAME, LT_ACCESS_KEY and LT_PROJECT_ID must all be set.")

    headers = get_auth_headers(username, access_key)

    test_run_id = explicit_test_run_id or get_current_test_run_id(project_id, headers)

    report_results = flatten_playwright_results(report_path)
    if not report_results:
        fail(f"No test results found in {report_path}.")

    instances = get_test_run_instances(test_run_id, headers)
    instance_by_tc_id = {
        instance["test_case_id"]: instance for instance in instances if instance.get("test_case_id")
    }

    updated_count = 0
    had_failures = False

    for title, status in report_results.items():
        tc_id = TEST_CASE_IDS.get(title)
        if not tc_id:
            print(f"  [SKIP] '{title}' has no mapped Test Manager test case id -- not updated.")
            continue

        instance = instance_by_tc_id.get(tc_id)
        if not instance:
            print(f"  [SKIP] '{title}' ({tc_id}) has no matching instance in test run {test_run_id}.")
            continue

        print(f"  Updating '{title}' ({tc_id}) -> {status}")
        if update_instance_status(instance["id"], status, headers):
            updated_count += 1
        if status == "Failed":
            had_failures = True

    if updated_count == 0:
        fail("No test run instances were updated -- check that the test run's test cases match TEST_CASE_IDS.")

    overall_status = "Failed" if had_failures else "Passed"
    print(f"Setting overall test run status to {overall_status}")
    if not update_run_status(test_run_id, overall_status, headers):
        fail("Failed to update the overall test run status.")

    print(f"Done. {updated_count} instance(s) updated; test run status = {overall_status}.")


if __name__ == "__main__":
    main()

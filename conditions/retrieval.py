"""Paced, bounded HTTPS requests for the forecast job."""

import json
import time
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from conditions.forecast import ForecastError

USER_AGENT = "ConditionsSet/3.0 (https://conditions-set.com/)"
TIMEOUT_SECONDS = 25
ATTEMPTS = 3


class MissingResource(ForecastError):
    """A cached forecast link may need a fresh coordinate lookup."""


class JsonClient:
    def __init__(self):
        self.next_request = 0.0

    def get(self, url):
        request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/geo+json"})
        for attempt in range(ATTEMPTS):
            delay = self.next_request - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            self.next_request = time.monotonic() + 1
            retry_after = 0
            try:
                with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                    return json.load(response)
            except HTTPError as error:
                error.close()
                if error.code in (404, 410):
                    raise MissingResource("Forecast resource unavailable.") from None
                if error.code != 429 and not 500 <= error.code <= 599:
                    raise ForecastError(f"Forecast service returned HTTP {error.code}.") from None
                wait = (error.headers or {}).get("Retry-After", "")
                if wait:
                    if not wait.isdigit() or int(wait) > 120:
                        raise ForecastError("Forecast service requested a later retry.") from None
                    retry_after = int(wait)
                if error.code == 429:
                    retry_after = max(retry_after, 6 * (attempt + 1))
            except (URLError, TimeoutError, OSError, HTTPException):
                pass
            except ValueError:
                raise ForecastError("Forecast service returned invalid JSON.") from None
            if attempt < ATTEMPTS - 1:
                time.sleep(retry_after or 60)
        raise ForecastError("Forecast service unavailable after three attempts.")

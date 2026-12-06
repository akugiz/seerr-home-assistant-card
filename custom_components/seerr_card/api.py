"""Small asynchronous client for the Seerr API."""

from __future__ import annotations

import asyncio
from typing import Any
from urllib.parse import quote

from aiohttp import ClientError, ClientResponse, ClientSession


class SeerrApiError(Exception):
    """Raised when Seerr returns an error or cannot be reached."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class SeerrUserError(SeerrApiError):
    """The configured user could not be verified."""


class SeerrClient:
    """Communicate with one Seerr server."""

    def __init__(
        self,
        session: ClientSession,
        base_url: str,
        api_key: str,
        verify_ssl: bool = True,
        user_id: int | None = None,
    ) -> None:
        cleaned_url = base_url.strip().rstrip("/")
        if cleaned_url.endswith("/api/v1"):
            self._base_url = cleaned_url
        else:
            self._base_url = f"{cleaned_url}/api/v1"

        self._session = session
        self._headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "X-Api-Key": api_key.strip(),
        }
        self._user_id = user_id
        if user_id is not None:
            self._headers["X-API-User"] = str(user_id)
        self._ssl = None if verify_ssl else False

    async def _decode_response(self, response: ClientResponse) -> Any:
        """Decode JSON and produce a useful API error message."""
        try:
            data = await response.json(content_type=None)
        except (ValueError, TypeError):
            data = await response.text()

        if response.status >= 400:
            if isinstance(data, dict):
                message = (
                    data.get("message")
                    or data.get("error")
                    or data.get("statusMessage")
                    or str(data)
                )
            else:
                message = str(data).strip() or response.reason
            raise SeerrApiError(f"Seerr returned HTTP {response.status}: {message}", response.status)

        return data

    async def request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
    ) -> Any:
        """Make one authenticated request."""
        url = f"{self._base_url}/{path.lstrip('/')}"
        try:
            async with asyncio.timeout(25):
                async with self._session.request(
                    method,
                    url,
                    headers=self._headers,
                    params=params,
                    json=json,
                    ssl=self._ssl,
                ) as response:
                    return await self._decode_response(response)
        except TimeoutError as err:
            raise SeerrApiError("Timed out while contacting Seerr") from err
        except ClientError as err:
            raise SeerrApiError(f"Could not contact Seerr: {err}") from err

    async def get_current_user(self) -> dict[str, Any]:
        """Validate the API key and return its Seerr user."""
        data = await self.request("GET", "/auth/me")
        if not isinstance(data, dict):
            raise SeerrApiError("Seerr returned an invalid user response")
        if self._user_id is not None and data.get("id") != self._user_id:
            raise SeerrUserError("Seerr did not return the configured user")
        return data

    async def search(self, query: str, page: int = 1) -> dict[str, Any]:
        """Search movies, TV shows and people."""
        # Seerr requires strict percent encoding for reserved characters.
        # Passing aiohttp ``params`` may encode spaces as ``+``, which some
        # Seerr releases reject. Build the query with ``quote`` so spaces use
        # ``%20`` and characters such as &, /, ? and # are safely encoded.
        encoded_query = quote(query, safe="")
        data = await self.request(
            "GET",
            f"/search?query={encoded_query}&page={int(page)}",
        )
        if not isinstance(data, dict):
            raise SeerrApiError("Seerr returned an invalid search response")
        return data

    async def ratings(self, media_type: str, media_id: int) -> dict:
        """Return the two Rotten Tomatoes percentages supplied by Seerr."""
        try:
            data = await self.request("GET", f"/{media_type}/{media_id}/ratings")
        except SeerrApiError as err:
            if err.status == 404:
                return {}
            raise
        if not isinstance(data, dict):
            raise SeerrApiError("Seerr returned an invalid ratings response")
        return {
            key: data[key] for key in ("criticsScore", "audienceScore")
            if type(data.get(key)) in (int, float) and 0 <= data[key] <= 100
        }

    async def popular(self, media_type: str) -> list:
        """Fetch the first page in Seerr Discover's popularity order."""
        section = {"movie": "movies", "tv": "tv"}[media_type]
        data = await self.request(
            "GET", f"/discover/{section}", params={"page": 1, "sortBy": "popularity.desc"}
        )
        if not isinstance(data, dict) or not isinstance(data.get("results"), list):
            raise SeerrApiError("Seerr returned an invalid discovery response")
        return data["results"]

    async def request_options(self, media_type: str, media_id: int | None, is_4k: bool) -> dict:
        """List requestable regular seasons and choices on the default service."""
        options = {"seasons": [], "profiles": [], "folders": [], "server_id": None}
        if media_type == "tv" and media_id is not None:
            show = await self.request("GET", f"/tv/{media_id}")
            info = show.get("mediaInfo") or {}
            status_key = "status4k" if is_4k else "status"
            blocked = {
                season["seasonNumber"] for season in info.get("seasons", [])
                if season.get(status_key) in (2, 3, 4, 5)
            }
            for request in info.get("requests", []):
                if bool(request.get("is4k")) == is_4k and request.get("status") in (1, 2):
                    blocked.update(s["seasonNumber"] for s in request.get("seasons", []))
            options["seasons"] = sorted(
                season["seasonNumber"] for season in show.get("seasons", [])
                if season["seasonNumber"] > 0 and season.get("episodeCount") != 0
                and season["seasonNumber"] not in blocked
            )

        service = "sonarr" if media_type == "tv" else "radarr"
        try:
            servers = await self.request("GET", f"/service/{service}")
            server = next((s for s in servers if s.get("isDefault")
                           and bool(s.get("is4k")) == is_4k), None)
            if server is not None:
                details = await self.request("GET", f"/service/{service}/{server['id']}")
                options["profiles"] = [
                    {"id": p["id"], "name": p["name"]} for p in details["profiles"]
                ]
                options["folders"] = [f["path"] for f in details["rootFolders"]]
                options["server_id"] = server["id"]
        except SeerrApiError:
            options["warning"] = "Could not load profiles and folders. You can use Seerr defaults."
        return options

    async def create_request(
        self,
        media_type: str,
        media_id: int,
        *,
        seasons: str | list[int] | None = None,
        is_4k: bool = False,
        server_id: int | None = None,
        profile_id: int | None = None,
        root_folder: str | None = None,
    ) -> dict[str, Any]:
        """Create a movie or TV request."""
        payload: dict[str, Any] = {
            "mediaType": media_type,
            "mediaId": media_id,
            "is4k": is_4k,
        }
        if media_type == "tv":
            payload["seasons"] = seasons if seasons is not None else "all"

        if server_id is not None:
            payload["serverId"] = server_id
        if profile_id is not None:
            payload["profileId"] = profile_id
        if root_folder is not None:
            payload["rootFolder"] = root_folder

        data = await self.request("POST", "/request", json=payload)
        if not isinstance(data, dict):
            raise SeerrApiError("Seerr returned an invalid request response")
        return data

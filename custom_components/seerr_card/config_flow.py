"""Config flow for Seerr Search Card."""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.config_entries import ConfigFlowResult
from homeassistant.const import CONF_API_KEY, CONF_URL
from homeassistant.core import HomeAssistant
from homeassistant.helpers import selector
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import SeerrApiError, SeerrClient, SeerrUserError
from .const import CONF_ALLOWED_REQUESTERS, CONF_SEERR_USER_ID, CONF_VERIFY_SSL, DEFAULT_VERIFY_SSL, DOMAIN

_LOGGER = logging.getLogger(__name__)


def _user_field(defaults: dict[str, Any]) -> dict:
    """Suggest the current ID while allowing the field to be cleared."""
    current = defaults.get(CONF_SEERR_USER_ID)
    description = {"suggested_value": str(current)} if current is not None else {}
    return {vol.Optional(CONF_SEERR_USER_ID, description=description): str}


def _set_user(data: dict[str, Any], value: str) -> None:
    value = value.strip()
    if value:
        if not value.isascii() or not value.isdecimal() or int(value) < 1:
            raise SeerrUserError("Enter a positive numeric Seerr user ID")
        data[CONF_SEERR_USER_ID] = int(value)
    else:
        data.pop(CONF_SEERR_USER_ID, None)


def _schema(defaults: dict[str, Any] | None = None) -> vol.Schema:
    """Build the user setup schema."""
    defaults = defaults or {}
    return vol.Schema(
        {
            vol.Required(CONF_URL, default=defaults.get(CONF_URL, "")): str,
            vol.Required(CONF_API_KEY, default=defaults.get(CONF_API_KEY, "")): str,
            **_user_field(defaults),
            vol.Optional(
                CONF_VERIFY_SSL,
                default=defaults.get(CONF_VERIFY_SSL, DEFAULT_VERIFY_SSL),
            ): bool,
        }
    )


async def _validate_input(hass: HomeAssistant, data: dict[str, Any]) -> dict[str, Any]:
    """Validate the Seerr connection and return display information."""
    client = SeerrClient(
        async_get_clientsession(hass),
        data[CONF_URL],
        data[CONF_API_KEY],
        data[CONF_VERIFY_SSL],
        data.get(CONF_SEERR_USER_ID),
    )
    user = await client.get_current_user()
    return {
        "title": user.get("username")
        or user.get("plexUsername")
        or user.get("email")
        or "Seerr"
    }


class SeerrCardConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow for Seerr Search Card."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Handle setup started by the user."""
        errors: dict[str, str] = {}

        if user_input is not None:
            normalized_url = user_input[CONF_URL].strip().rstrip("/")
            user_input[CONF_URL] = normalized_url

            try:
                data = dict(user_input)
                _set_user(data, user_input.get(CONF_SEERR_USER_ID, ""))
                info = await _validate_input(self.hass, data)
            except SeerrUserError:
                errors[CONF_SEERR_USER_ID] = "invalid_user"
            except SeerrApiError as err:
                message = str(err).lower()
                if "401" in message or "403" in message or "unauthorized" in message:
                    errors["base"] = "invalid_auth"
                else:
                    errors["base"] = "cannot_connect"
            except Exception:  # Home Assistant displays a safe generic error.
                _LOGGER.exception("Unexpected error while validating Seerr")
                errors["base"] = "unknown"
            else:
                await self.async_set_unique_id(normalized_url.lower())
                self._abort_if_unique_id_configured()
                return self.async_create_entry(title=info["title"], data=data)

        return self.async_show_form(
            step_id="user",
            data_schema=_schema(user_input),
            errors=errors,
        )

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Change the account while preserving the connection settings."""
        entry = self._get_reconfigure_entry()
        users = await self.hass.auth.async_get_users()
        choices = [
            {"value": user.id, "label": user.name or user.id}
            for user in users if user.is_active and not user.system_generated and not user.is_admin
        ]
        choices.sort(key=lambda item: item["label"].casefold())
        eligible = {item["value"] for item in choices}
        errors = {}
        if user_input is not None:
            data = dict(entry.data)
            data[CONF_ALLOWED_REQUESTERS] = [
                uid for uid in user_input.get(CONF_ALLOWED_REQUESTERS, []) if uid in eligible
            ]
            try:
                _set_user(data, user_input.get(CONF_SEERR_USER_ID, ""))
                info = await _validate_input(self.hass, data)
            except SeerrUserError:
                errors[CONF_SEERR_USER_ID] = "invalid_user"
            except SeerrApiError as err:
                if "HTTP 401" in str(err) or "HTTP 403" in str(err):
                    errors["base"] = "invalid_auth"
                else:
                    errors["base"] = "cannot_connect"
            else:
                return self.async_update_reload_and_abort(entry, data=data, title=info["title"])
        defaults = entry.data if user_input is None else user_input
        fields = _user_field(defaults)
        selected = [uid for uid in defaults.get(CONF_ALLOWED_REQUESTERS, []) if uid in eligible]
        fields[vol.Optional(CONF_ALLOWED_REQUESTERS, default=selected)] = selector.SelectSelector(
            selector.SelectSelectorConfig(options=choices, multiple=True, mode=selector.SelectSelectorMode.DROPDOWN)
        )
        return self.async_show_form(
            step_id="reconfigure", data_schema=vol.Schema(fields), errors=errors
        )

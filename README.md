# Seerr Search Card for Home Assistant

Search for movies and TV shows in Seerr directly from a Home Assistant dashboard, then send the request without opening Seerr.

![Seerr Search Card for Home Assistant](photo.png)
![Seerr Search Card for Home Assistant](photo2.png)

## Features

- Popular posters show the TMDB percentage. Open a title for Rotten Tomatoes critic and audience scores when available, or choose **See ratings** in a multi-result search. The **Show rating** setting controls both views.

- Browse two scrollable rows of up to 12 popular movies and 12 popular TV shows from Seerr. Select a poster for details and request options. Hide the rows in the visual editor or set `show_popular: false`.

- Filter search results by Movies or TV shows. Counts reflect the current result set.
- Expand Overview to read a full synopsis, including on narrow dashboards.
- Show live movie and TV suggestions while typing.
- Display posters, year, rating, overview and request status.
- Choose individual TV seasons or select all requestable regular seasons.
- Choose a quality profile and root folder from the default Sonarr or Radarr server for the card’s 4K setting, or keep Seerr defaults.
- Optional 4K requests.
- Visual dashboard card editor.
- Seerr API key is stored in the Home Assistant integration config, not in the card or browser.
- Home Assistant administrators and selected household users can create requests.
- The dashboard JavaScript resource is registered automatically in normal Lovelace storage mode.

## HACS installation

This repository can currently be installed as a **HACS custom repository**:

1. Open **HACS**.
2. Open the three-dot menu and choose **Custom repositories**.
3. Add `https://github.com/akugiz/seerr-home-assistant-card`.
4. Select **Integration** as the category.
5. Install **Seerr Search Card**.
6. Restart Home Assistant.
7. Open **Settings → Devices & services → Add integration**.
8. Search for **Seerr Search Card**.
9. Enter your Seerr URL and API key.

No files, `configuration.yaml`, `secrets.yaml`, or dashboard resources need to be added manually.

After setup, add **Seerr Search Card** from the normal Home Assistant dashboard card picker.

## Use a dedicated Seerr account

Open **Users** in Seerr, select the account, and copy its numeric ID from the profile URL. For example, `/users/7` means the ID is `7`.
In Home Assistant, open **Settings → Devices & services → Seerr Search Card**, open the integration entry’s **⋮ → Reconfigure**, enter the ID, and submit. New installations can enter the ID during setup.
The integration uses the server API key with that account’s Seerr permissions for searches and requests. Clear the ID to use the API key’s default account again.

## Radarr & Sonarr Activity card

Connect **Radarr** and/or **Sonarr** under **Settings → Devices & services → Add integration** using each application’s URL and API key. Then select **Edit dashboard → Add card → Radarr & Sonarr Activity**. The card uses these Home Assistant connections on the server. It is available to administrators and the Seerr integration’s **Allowed requesters**.

The separate card refreshes every 30 seconds. Each server shows up to 15 queue items and its 15 latest history events. Queue items include progress, ETA, and reported import warnings. History includes grabs, successful imports and failures. Toggle either application, the queue, or history in the editor. Manual card type: `custom:seerr-media-activity-card`.

## Card configuration

Under **Movie defaults (Radarr)** and **TV defaults (Sonarr)**, select a quality profile and root folder for this card. Each request opens with those selections and lets you change them before sending. A blank selection or an unavailable profile or folder falls back to **Seerr default**. Manual YAML keys are `movie_quality_profile`, `movie_root_folder`, `tv_quality_profile`, and `tv_root_folder`. Use the profile name and exact folder path.

The visual editor covers the normal options. Manual YAML is also supported:

```yaml
type: custom:seerr-search-card
title: Search movies & TV
max_results: 12
live_suggestions: true
show_overview: true
show_rating: true
poster_width: 92
is_4k: false
```

Live suggestions start after two characters and wait briefly before searching, which avoids sending a Seerr request for every keypress. Use the arrow keys and Enter, or click a suggestion.

## Finding the Seerr API key

In Seerr, open:

**Settings → General → API Key**

Keep this key private because it may have administrator-level access to Seerr.

## Important notes

- Select **Choose seasons** on a TV result or **Request movie** on a movie result. Review your choices and press **Send request**.
- `is_4k: true` requires a correctly configured default 4K Radarr/Sonarr service in Seerr.
- Automatic card resource registration works with the normal Home Assistant Lovelace storage mode. Users who run Lovelace resources entirely from YAML must add `/seerr_card/seerr-search-card.js?v=0.10.0` as a JavaScript module themselves.

## Updating

HACS will update everything under `custom_components/seerr_card`, including the backend and dashboard card.

## Troubleshooting

### Integration does not appear after installing

Restart Home Assistant, then clear the browser cache and search again under **Settings → Devices & services → Add integration**.

### Search fails

Confirm that Home Assistant can reach the Seerr address and port. Check **Settings → System → Logs** for `seerr_card` errors.

### The card is missing from the card picker

Restart Home Assistant and perform a hard refresh. The integration automatically registers the card resource when Lovelace is in storage mode.

### Request is rejected

As a Home Assistant administrator, open **Settings → Devices & services → Seerr Search Card → ⋮ → Reconfigure → Allowed requesters**. Select household members by their Home Assistant account names and submit. Remove a name to revoke access. An empty list allows only administrators. Requests use the integration’s configured Seerr account and its permissions.

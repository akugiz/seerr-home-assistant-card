import "./media-activity-card.js?v=0.10.0";
/* Seerr Search Card v0.10.0 */
class SeerrSearchCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass = null;
    this._results = [];
    this._loading = false;
    this._error = "";
    this._query = "";
    this._initialized = false;
    this._filter = "all";
    this._searchRequest = 0;
    this._popular = {};
    this._pending = new Set();
    this._suggestions = [];
    this._suggestionsLoading = false;
    this._suggestionsOpen = false;
    this._activeSuggestion = -1;
    this._suggestionTimer = null;
    this._suggestionRequest = 0;
  }

  disconnectedCallback() {
    clearTimeout(this._suggestionTimer);
    this._suggestionRequest += 1;
  }

  setConfig(config) {
    this._config = {
      title: "Search movies & TV",
      max_results: 12,
      show_overview: true,
      show_rating: true,
      poster_width: 92,
      live_suggestions: true,
      show_popular: true,
      ...config,
    };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._initialized) {
      this._initialized = true;
      this._render();
    }
  }

  getCardSize() {
    return Math.max(3, Math.ceil(this._results.length * 2.2) + 2) + (this._config.show_popular ? 6 : 0);
  }

  getGridOptions() {
    return {
      columns: 12,
      min_columns: 6,
      max_columns: 12,
    };
  }

  static getConfigElement() {
    return document.createElement("seerr-search-card-editor");
  }

  static editorForm() {
    return {
      schema: [
        { name: "title", selector: { text: {} } },
        {
          name: "max_results",
          selector: { number: { min: 1, max: 30, step: 1, mode: "slider" } },
        },
        {
          name: "poster_width",
          selector: { number: { min: 60, max: 150, step: 2, mode: "slider", unit_of_measurement: "px" } },
        },
        { name: "show_popular", selector: { boolean: {} } },
        { name: "live_suggestions", selector: { boolean: {} } },
        { name: "show_overview", selector: { boolean: {} } },
        { name: "show_rating", selector: { boolean: {} } },
        { name: "is_4k", selector: { boolean: {} } },
      ],
      computeLabel: (schema) => ({
        title: "Card title",
        max_results: "Maximum search results",
        poster_width: "Poster width",
        show_popular: "Show popular movies and TV shows",
        live_suggestions: "Show suggestions while typing",
        show_overview: "Show description",
        show_rating: "Show rating",
        is_4k: "Request 4K versions",
      }[schema.name]),
    };
  }

  static getStubConfig() {
    return {
      title: "Search movies & TV",
      max_results: 12,
      live_suggestions: true,
      show_popular: true,
      show_overview: true,
      show_rating: true,
    };
  }

  async _callWS(message) {
    if (!this._hass) throw new Error("Home Assistant is not ready");
    const response = await this._hass.connection.sendMessagePromise(message);
    return response && Object.prototype.hasOwnProperty.call(response, "result")
      ? response.result
      : response;
  }

  _scheduleSuggestions(value) {
    this._query = value;
    clearTimeout(this._suggestionTimer);
    const requestId = ++this._suggestionRequest;
    const query = value.trim();

    if (!this._config.live_suggestions || query.length < 2) {
      this._suggestions = [];
      this._suggestionsLoading = false;
      this._suggestionsOpen = false;
      this._activeSuggestion = -1;
      this._renderSuggestions();
      return;
    }

    this._suggestionsLoading = true;
    this._suggestionsOpen = true;
    this._activeSuggestion = -1;
    this._renderSuggestions();

    this._suggestionTimer = setTimeout(
      () => this._loadSuggestions(query, requestId),
      350,
    );
  }

  async _loadSuggestions(query, requestId) {
    try {
      const data = await this._callWS({
        type: "seerr_card/search",
        query,
        page: 1,
        limit: 6,
      });

      if (requestId !== this._suggestionRequest || query !== this._query.trim()) return;
      this._suggestions = Array.isArray(data?.results) ? data.results.slice(0, 6) : [];
      this._suggestionsOpen = this._suggestions.length > 0;
    } catch (error) {
      if (requestId !== this._suggestionRequest) return;
      this._suggestions = [];
      this._suggestionsOpen = false;
      console.warn("Seerr suggestions failed", error);
    } finally {
      if (requestId !== this._suggestionRequest) return;
      this._suggestionsLoading = false;
      this._renderSuggestions();
    }
  }

  _closeSuggestions(clear = false) {
    clearTimeout(this._suggestionTimer);
    this._suggestionsOpen = false;
    this._suggestionsLoading = false;
    this._activeSuggestion = -1;
    if (clear) this._suggestions = [];
    this._renderSuggestions();
  }

  _moveSuggestion(direction) {
    if (!this._suggestionsOpen || !this._suggestions.length) return;
    const count = this._suggestions.length;
    this._activeSuggestion = (this._activeSuggestion + direction + count) % count;
    this._renderSuggestions();
    this.shadowRoot
      ?.querySelector(`.suggestion[data-index="${this._activeSuggestion}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }

  _selectSuggestion(index) {
    this._selectTitle(this._suggestions[index]);
  }

  _selectTitle(item) {
    if (!item) return;

    clearTimeout(this._suggestionTimer);
    this._suggestionRequest += 1;
    this._query = item.title || "";
    this._searchRequest += 1;
    this._filter = "all";
    this._results = [item];
    this._error = "";
    this._loading = false;
    this._suggestions = [];
    this._suggestionsOpen = false;
    this._suggestionsLoading = false;
    this._activeSuggestion = -1;
    this._render();
  }

  async _search(queryOverride) {
    const input = this.shadowRoot.querySelector("#searchInput");
    const query = String(queryOverride ?? input?.value ?? this._query).trim();
    this._query = query;
    clearTimeout(this._suggestionTimer);
    this._suggestionRequest += 1;
    this._suggestions = [];
    this._suggestionsOpen = false;
    this._suggestionsLoading = false;
    this._activeSuggestion = -1;

    if (query.length < 2) {
      this._error = "Enter at least 2 characters.";
      this._render();
      return;
    }

    const searchRequest = ++this._searchRequest;
    this._filter = "all";
    this._loading = true;
    this._error = "";
    this._results = [];
    this._render();

    try {
      const data = await this._callWS({
        type: "seerr_card/search",
        query,
        page: 1,
        limit: Number(this._config.max_results) || 12,
      });
      if (searchRequest !== this._searchRequest) return;
      this._results = Array.isArray(data?.results) ? data.results : [];
      if (!this._results.length) this._error = "No movies or TV shows found.";
    } catch (error) {
      if (searchRequest !== this._searchRequest) return;
      this._error = this._errorMessage(error, "Search failed");
    } finally {
      if (searchRequest !== this._searchRequest) return;
      this._loading = false;
      this._render();
    }
  }

  async _openRequest(item) {
    if (this.shadowRoot.querySelector("dialog")) return;
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-labelledby", "requestTitle");
    dialog.innerHTML = `
      <h2 id="requestTitle">Request ${this._escape(item.title)}</h2>
      <form><div class="choices" aria-live="polite">Loading options…</div>
        <div class="dialog-actions">
          <button type="button" class="cancel">Cancel</button>
          <button type="submit" disabled>Send request</button>
        </div>
      </form>`;
    this.shadowRoot.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.querySelector(".cancel").onclick = () => dialog.close();
    dialog.showModal();
    const choices = dialog.querySelector(".choices");
    const submit = dialog.querySelector('[type="submit"]');
    const isTv = item.media_type === "tv";
    try {
      const options = await this._callWS({
        type: "seerr_card/request_options", media_type: item.media_type,
        media_id: item.id, is_4k: Boolean(this._config.is_4k),
      });
      if (!dialog.open || !dialog.isConnected) return;
      const seasonChoices = options.seasons.map(number =>
        `<label><input type="checkbox" name="season" value="${Number(number)}"> Season ${Number(number)}</label>`
      ).join("");
      const select = (name, label, rows) => `<label>${label}<select name="${name}">
        <option value="">Seerr default</option>${rows.join("")}</select></label>`;
      choices.innerHTML = `
        ${isTv ? `<fieldset><legend>Seasons</legend>${seasonChoices
          ? `<label><input type="checkbox" name="all"> All requestable seasons</label>${seasonChoices}`
          : "No seasons available to request."}</fieldset>` : ""}
        ${select("profile", "Quality profile", options.profiles.map(p =>
          `<option value="${Number(p.id)}">${this._escape(p.name)}</option>`))}
        ${select("folder", "Root folder", options.folders.map(path =>
          `<option value="${this._escape(path)}">${this._escape(path)}</option>`))}
        ${options.warning ? `<small>${this._escape(options.warning)}</small>` : ""}`;
      const preferredProfile = options.profiles.find(p => p.name === this._config[item.media_type + "_quality_profile"]);
      if (preferredProfile) choices.querySelector('[name="profile"]').value = String(preferredProfile.id);
      const preferredFolder = this._config[item.media_type + "_root_folder"];
      if (options.folders.includes(preferredFolder)) choices.querySelector('[name="folder"]').value = preferredFolder;
      const seasons = [...choices.querySelectorAll('[name="season"]')];
      const all = choices.querySelector('[name="all"]');
      const selected = () => seasons.filter(box => box.checked).map(box => Number(box.value));
      submit.disabled = isTv;
      choices.onchange = event => {
        if (all) {
          if (event.target === all) seasons.forEach(box => { box.checked = all.checked; });
          const count = selected().length;
          all.checked = count === seasons.length;
          all.indeterminate = count > 0 && count < seasons.length;
        }
        submit.disabled = isTv && !selected().length;
      };
      dialog.querySelector("form").onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        const profile = choices.querySelector('[name="profile"]').value;
        const folder = choices.querySelector('[name="folder"]').value;
        const overrides = {};
        if (isTv) overrides.seasons = selected();
        if (profile !== "") overrides.profile_id = Number(profile);
        if (folder) overrides.root_folder = folder;
        if ((profile !== "" || folder) && options.server_id != null) overrides.server_id = options.server_id;
        await this._request(item, submit, overrides);
      };
    } catch (error) {
      choices.textContent = this._errorMessage(error, "Could not load request options.");
    }
  }

  async _request(item, button, overrides) {
    const key = item.media_type + ":" + item.id;
    if (!this._canRequest(item) || this._pending.has(key)) return;
    this._pending.add(key);

    button.disabled = true;
    button.textContent = "Requesting…";
    this._error = "";

    try {
      const response = await this._callWS({
        type: "seerr_card/request",
        media_type: item.media_type,
        media_id: item.id,
        ...overrides,
        is_4k: Boolean(this._config.is_4k),
      });
      for (const result of this._results) {
        if (result.id === item.id && result.media_type === item.media_type) {
          result[this._config.is_4k ? "media_status_4k" : "media_status"] = response?.media_status ?? 2;
          result[this._config.is_4k ? "request_status_4k" : "request_status"] = response?.status ?? 1;
        }
      }
    } catch (error) {
      this._error = this._errorMessage(error, "Request failed");
    } finally {
      this._pending.delete(key);
      this._render();
    }
  }

  _errorMessage(error, fallback) {
    return (
      error?.message ||
      error?.error?.message ||
      error?.error?.code ||
      (typeof error === "string" ? error : fallback)
    );
  }

  _status(item) {
    const mediaStatus = Number((this._config.is_4k ? item.media_status_4k : item.media_status) || 0);
    const requestStatus = Number((this._config.is_4k ? item.request_status_4k : item.request_status) || 0);

    if (mediaStatus === 5) return { text: "Available", kind: "available" };
    if (mediaStatus === 4) return { text: "Partially available", kind: "partial" };
    if (mediaStatus === 3) return { text: "Downloading", kind: "processing" };
    if (mediaStatus === 2) return { text: "Requested", kind: "requested" };
    if (requestStatus === 1) return { text: "Pending approval", kind: "requested" };
    if (requestStatus === 2) return { text: "Approved", kind: "processing" };
    return { text: "Not requested", kind: "none" };
  }

  _canRequest(item) {
    const mediaStatus = Number((this._config.is_4k ? item.media_status_4k : item.media_status) || 0);
    const requestStatus = Number((this._config.is_4k ? item.request_status_4k : item.request_status) || 0);
    if (item.media_type === "tv") return mediaStatus !== 5;
    return ![2, 3, 4, 5].includes(mediaStatus) && ![1, 2].includes(requestStatus);
  }

  _year(item) {
    return item.date ? String(item.date).slice(0, 4) : "";
  }

  _poster(item) {
    if (!item.poster_path) return "";
    return `https://image.tmdb.org/t/p/w342${item.poster_path}`;
  }

  _escape(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  _suggestionHtml(item, index) {
    const poster = this._poster(item);
    const year = this._year(item);
    const type = item.media_type === "tv" ? "TV" : "Movie";
    const active = index === this._activeSuggestion;

    return `
      <button
        type="button"
        class="suggestion${active ? " active" : ""}"
        data-index="${index}"
        role="option"
        aria-selected="${active}"
      >
        <span class="suggestion-poster">
          ${poster
            ? `<img src="${this._escape(poster)}" alt="" loading="lazy">`
            : `<span class="suggestion-no-poster">🎬</span>`}
        </span>
        <span class="suggestion-text">
          <span class="suggestion-title">${this._escape(item.title)}</span>
          <span class="suggestion-meta">${this._escape(type)}${year ? ` · ${this._escape(year)}` : ""}</span>
        </span>
      </button>`;
  }

  _renderSuggestions() {
    const box = this.shadowRoot?.querySelector("#suggestions");
    const input = this.shadowRoot?.querySelector("#searchInput");
    if (!box) return;

    const visible = Boolean(
      this._config.live_suggestions &&
      this._suggestionsOpen &&
      (this._suggestionsLoading || this._suggestions.length),
    );

    box.hidden = !visible;
    input?.setAttribute("aria-expanded", String(visible));

    if (!visible) {
      box.innerHTML = "";
      return;
    }

    box.innerHTML = this._suggestionsLoading
      ? `<div class="suggestion-loading"><span class="mini-spinner"></span>Finding matches…</div>`
      : this._suggestions.map((item, index) => this._suggestionHtml(item, index)).join("");

    box.querySelectorAll("button.suggestion").forEach((button) => {
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("mouseenter", () => {
        this._activeSuggestion = Number(button.dataset.index);
        box.querySelectorAll("button.suggestion").forEach((itemButton) => {
          const isActive = itemButton === button;
          itemButton.classList.toggle("active", isActive);
          itemButton.setAttribute("aria-selected", String(isActive));
        });
      });
      button.addEventListener("click", () => {
        this._selectSuggestion(Number(button.dataset.index));
      });
    });
  }

  _tmdbPercent(item) {
    const score = Number(item.vote_average);
    return score > 0 && score <= 10 ? Math.round(score * 10) + "%" : "";
  }

  _ratingsHtml(item) {
    const tmdb = this._tmdbPercent(item);
    const badges = tmdb ? [`<span>TMDB ${tmdb}</span>`] : [];
    for (const [field, label] of [["criticsScore", "🍅 Critics"], ["audienceScore", "🍿 Audience"]]) {
      const score = item.rtScores?.[field];
      if (Number.isFinite(score)) badges.push(`<span title="Rotten Tomatoes">${label} ${score}%</span>`);
    }
    if (item.ratingsLoading) badges.push("Loading ratings…");
    else if (!item.rtScores) badges.push(`<button type="button" class="load-ratings">${item.ratingsFailed ? "Retry ratings" : "See ratings"}</button>`);
    return badges.join("");
  }

  async _loadRatings(item) {
    if (item.ratingsLoading || item.rtScores) return;
    item.ratingsLoading = true;
    const update = () => {
      const index = this._results.indexOf(item);
      const box = this.shadowRoot.querySelector(`.ratings[data-index="${index}"]`);
      if (box) box.innerHTML = this._ratingsHtml(item);
    };
    update();
    try {
      item.rtScores = await this._callWS({
        type: "seerr_card/ratings", media_type: item.media_type, media_id: item.id,
      });
    } catch {
      item.ratingsFailed = true;
    } finally {
      item.ratingsLoading = false;
      update();
    }
  }

  _resultHtml(item, index) {
    const status = this._status(item);
    const poster = this._poster(item);
    const year = this._year(item);
    const type = item.media_type === "tv" ? "TV" : "Movie";
    const canRequest = this._canRequest(item);
    const pending = this._pending.has(item.media_type + ":" + item.id);

    return `
      <article class="result">
        <div class="poster" style="width:${Number(this._config.poster_width) || 92}px">
          ${poster
            ? `<img src="${this._escape(poster)}" alt="${this._escape(item.title)} poster" loading="lazy">`
            : `<div class="no-poster">🎬</div>`}
        </div>
        <div class="details">
          <div class="topline">
            <div>
              <div class="title">${this._escape(item.title)}</div>
              <div class="meta">
                ${this._escape(type)}${year ? ` · ${this._escape(year)}` : ""}
              </div>
            </div>
            <span class="status ${status.kind}">${this._escape(status.text)}</span>
          </div>
          ${this._config.show_rating ? `<div class="ratings" data-index="${index}" aria-live="polite">${this._ratingsHtml(item)}</div>` : ""}
          ${this._config.show_overview && item.overview
            ? `<details class="synopsis"><summary>Overview</summary><p>${this._escape(item.overview)}</p></details>`
            : ""}
          ${canRequest ? `<div class="actions">
            <button class="request" data-index="${index}" ${pending ? "disabled" : ""}>
              ${pending ? "Requesting…" : item.media_type === "tv" ? "Choose seasons" : "Request movie"}
            </button>
          </div>` : ""}
        </div>
      </article>`;
  }

  async _loadPopular(type) {
    if (!this._hass || this._popular[type]) return;
    this._popular[type] = { loading: true };
    try {
      const data = await this._callWS({ type: "seerr_card/popular", media_type: type });
      this._popular[type] = { items: data.results };
    } catch (error) {
      this._popular[type] = { error: this._errorMessage(error, "Could not load titles.") };
    }
    this._renderPopular(type);
  }

  _renderPopular(type) {
    const row = this.shadowRoot.querySelector(`[data-shelf="${type}"]`);
    if (!row) return;
    const feed = this._popular[type];
    if (!feed || feed.loading) {
      row.textContent = "Loading…";
      this._loadPopular(type);
    } else if (feed.error) {
      row.innerHTML = `<span>${this._escape(feed.error)}</span><button type="button">Retry</button>`;
      row.querySelector("button").onclick = () => {
        delete this._popular[type];
        this._renderPopular(type);
      };
    } else if (!feed.items.length) {
      row.textContent = "No titles found.";
    } else {
      row.innerHTML = feed.items.map((item, index) => {
        const poster = this._poster(item);
        const score = this._config.show_rating && this._tmdbPercent(item);
        return `<button class="pick" type="button" data-index="${index}" title="${this._escape(item.title)}">
          <span class="cover">${poster ? `<img loading="lazy" src="${this._escape(poster)}" alt="">` : "🎬"}
            ${score ? `<span class="poster-score" aria-label="TMDB ${score}">★ ${score}</span>` : ""}</span>
          <span class="caption">${this._escape(item.title)}</span></button>`;
      }).join("");
      row.querySelectorAll(".pick").forEach(button => {
        button.onclick = () => {
          this._selectTitle(feed.items[Number(button.dataset.index)]);
          const result = this.shadowRoot.querySelector(".result");
          result.tabIndex = -1;
          result.focus({ preventScroll: true });
          result.scrollIntoView({ block: "nearest" });
        };
      });
    }
  }

  _filtersHtml() {
    if (!this._results.length) return "";
    const filters = [["all", "All"], ["movie", "Movies"], ["tv", "TV shows"]];
    const buttons = filters.map(([type, label]) => {
      const count = this._results.filter(item => type === "all" || item.media_type === type).length;
      return `<button type="button" class="filter" data-filter="${type}"
        aria-pressed="${this._filter === type}" ${count ? "" : "disabled"}>${label} · ${count}</button>`;
    });
    return `<div class="filters" role="group" aria-label="Filter search results">${buttons.join("")}</div>`;
  }

  _render() {
    if (!this.shadowRoot) return;

    const title = this._escape(this._config.title || "Search movies & TV");
    const content = this._loading
      ? `<div class="loading"><span class="spinner"></span>Searching Seerr…</div>`
      : this._results.map((item, index) =>
          this._filter === "all" || item.media_type === this._filter ? this._resultHtml(item, index) : "").join("");

    this.shadowRoot.innerHTML = `
      <style>
        :host { display:block; container-type:inline-size; }
        ha-card { overflow:hidden; }
        .header { padding:18px 18px 10px; font-size:20px; font-weight:600; }
        .popular { padding:0 18px 14px; }
        .popular h3 { margin:12px 0 8px; font-size:16px; }
        .shelf { display:flex; gap:9px; overflow-x:auto; padding:2px 2px 6px; align-items:start; }
        .shelf .pick { flex:0 0 84px; background:transparent; color:var(--primary-text-color);
          padding:0; text-align:start; font-size:12px; }
        .ratings { display:flex; flex-wrap:wrap; align-items:center; gap:5px; font-size:12px; }
        .ratings:not(:empty) { margin-top:7px; }
        .ratings span, .load-ratings { background:var(--secondary-background-color);
          color:var(--primary-text-color); font-size:12px; padding:4px 7px; border-radius:7px; }
        .poster-score { position:absolute; top:4px; right:4px; border-radius:5px;
          padding:2px 4px; color:white; background:rgba(0,0,0,.84); font-size:11px; }
        .cover { position:relative; display:grid; place-items:center; aspect-ratio:2/3; overflow:hidden;
          border-radius:8px; background:var(--secondary-background-color); }
        .cover img { width:100%; height:100%; object-fit:cover; }
        .caption { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;
          overflow:hidden; overflow-wrap:anywhere; margin-top:5px; }
        .search-row { display:flex; align-items:flex-start; gap:8px; padding:0 18px 16px; }
        .search-wrap { flex:1; min-width:0; }
        input {
          width:100%; box-sizing:border-box; border:1px solid var(--divider-color);
          border-radius:12px; padding:11px 13px; font:inherit;
          color:var(--primary-text-color); background:var(--card-background-color);
          outline:none;
        }
        input:focus { border-color:var(--primary-color); box-shadow:0 0 0 1px var(--primary-color); }
        button {
          border:0; border-radius:10px; padding:10px 14px; font:inherit;
          font-weight:600; cursor:pointer; color:var(--text-primary-color, white);
          background:var(--primary-color);
        }
        button:disabled { cursor:default; opacity:.62; }
        dialog { box-sizing:border-box; width:min(390px,92vw); max-height:85vh; overflow:auto;
          padding:20px; border:1px solid var(--divider-color); border-radius:16px;
          color:var(--primary-text-color); background:var(--card-background-color,#fff); }
        dialog::backdrop { background:rgba(0,0,0,.55); }
        dialog h2 { font-size:19px; margin:0 0 16px; }
        .choices { display:grid; gap:14px; }
        .choices fieldset { margin:0; border:1px solid var(--divider-color); border-radius:8px;
          max-height:30vh; overflow:auto; }
        .choices fieldset label { display:block; padding:5px 0; }
        .choices input { width:auto; accent-color:var(--primary-color); }
        .choices select { display:block; margin-top:4px; padding:8px; width:100%;
          font:inherit; background:var(--card-background-color); color:var(--primary-text-color); }
        .dialog-actions { margin-top:18px; display:flex; justify-content:flex-end; gap:8px; }
        .cancel { background:var(--secondary-background-color); color:var(--primary-text-color); }
        .suggestions {
          margin-top:6px; overflow:hidden; max-height:390px; overflow-y:auto;
          border:1px solid var(--divider-color); border-radius:12px;
          background:var(--card-background-color); box-shadow:var(--ha-card-box-shadow, 0 4px 14px rgba(0,0,0,.18));
        }
        .suggestions[hidden] { display:none; }
        .suggestion {
          width:100%; display:flex; align-items:center; gap:10px; padding:8px;
          border-radius:0; color:var(--primary-text-color); background:transparent;
          text-align:left; font-weight:400;
        }
        .suggestion + .suggestion { border-top:1px solid var(--divider-color); }
        .suggestion:hover, .suggestion.active { background:var(--secondary-background-color); }
        .suggestion-poster {
          width:36px; height:54px; flex:0 0 36px; overflow:hidden; border-radius:6px;
          background:var(--secondary-background-color); display:grid; place-items:center;
        }
        .suggestion-poster img { width:100%; height:100%; object-fit:cover; display:block; }
        .suggestion-no-poster { font-size:18px; }
        .suggestion-text { min-width:0; display:flex; flex-direction:column; gap:3px; }
        .suggestion-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; }
        .suggestion-meta { color:var(--secondary-text-color); font-size:12px; }
        .suggestion-loading {
          min-height:56px; display:flex; align-items:center; justify-content:center;
          gap:8px; color:var(--secondary-text-color); font-size:13px;
        }
        .mini-spinner {
          width:14px; height:14px; border:2px solid var(--divider-color);
          border-top-color:var(--primary-color); border-radius:50%; animation:spin .8s linear infinite;
        }
        #errorBox {
          margin:0 18px 14px; padding:10px 12px; border-radius:10px;
          background:var(--error-color); color:white;
        }
        .results { border-top:1px solid var(--divider-color); }
        .result { display:flex; gap:14px; padding:15px 18px; border-bottom:1px solid var(--divider-color); }
        .result:last-child { border-bottom:0; }
        .poster { align-self:flex-start; max-width:32%; flex:0 0 auto; aspect-ratio:2/3; border-radius:9px; overflow:hidden; background:var(--secondary-background-color); }
        .poster img { width:100%; height:100%; display:block; object-fit:cover; }
        .no-poster { height:100%; display:grid; place-items:center; font-size:30px; }
        .details { min-width:0; flex:1; display:flex; flex-direction:column; }
        .topline { display:flex; gap:10px; justify-content:space-between; align-items:flex-start; }
        .title { overflow-wrap:anywhere; font-size:16px; line-height:1.25; font-weight:650; color:var(--primary-text-color); }
        .meta { margin-top:4px; font-size:13px; color:var(--secondary-text-color); }
        .status { white-space:nowrap; padding:4px 8px; border-radius:999px; font-size:11px; font-weight:700; background:var(--secondary-background-color); }
        .status.available { background:rgba(67,160,71,.18); color:var(--success-color, #43a047); }
        .status.partial { background:rgba(251,140,0,.18); color:var(--warning-color, #fb8c00); }
        .status.processing, .status.requested { background:rgba(3,169,244,.18); color:var(--info-color, #039be5); }
        .synopsis { margin-top:8px; color:var(--secondary-text-color); font-size:13px; }
        .synopsis summary { cursor:pointer; padding:4px 0; }
        .synopsis p { margin:5px 0; line-height:1.5; overflow-wrap:anywhere; }
        .filters { display:flex; flex-wrap:wrap; gap:6px; padding:0 18px 14px; }
        .filter { border-radius:999px; padding:7px 12px; font-size:13px;
          color:var(--primary-text-color); background:var(--secondary-background-color); }
        .filter[aria-pressed="true"] { background:var(--primary-color); color:var(--text-primary-color,white); }
        .actions { margin-top:auto; padding-top:10px; }
        .request { padding:8px 11px; font-size:13px; }
        .loading { min-height:110px; display:flex; align-items:center; justify-content:center; gap:10px; color:var(--secondary-text-color); }
        .spinner { width:18px; height:18px; border:2px solid var(--divider-color); border-top-color:var(--primary-color); border-radius:50%; animation:spin .8s linear infinite; }
        @keyframes spin { to { transform:rotate(360deg); } }
        @container (max-width:520px) {
          .header { padding:15px 14px 9px; }
          .search-row { padding:0 14px 14px; }
          .result { padding:13px 14px; gap:11px; }
          .topline { flex-direction:column; gap:6px; }
        }
      </style>
      <ha-card>
        <div class="header">${title}</div>
        <div class="search-row">
          <div class="search-wrap">
            <input
              id="searchInput"
              type="search"
              placeholder="Movie or TV title…"
              value="${this._escape(this._query)}"
              autocomplete="off"
              aria-label="Movie or TV title"
              role="combobox"
              aria-autocomplete="list"
              aria-controls="suggestions"
              aria-expanded="false"
            >
            <div id="suggestions" class="suggestions" role="listbox" hidden></div>
          </div>
          <button id="searchButton" ${this._loading ? "disabled" : ""}>Search</button>
        </div>
        <div id="errorBox" ${this._error ? "" : "hidden"}>${this._escape(this._error)}</div>
        ${this._filtersHtml()}
        <div class="results">${content}</div>
        ${this._config.show_popular ? `<div class="popular">
          <h3>Popular movies</h3><div class="shelf" data-shelf="movie"></div>
          <h3>Popular TV shows</h3><div class="shelf" data-shelf="tv"></div>
        </div>` : ""}
      </ha-card>`;

    const input = this.shadowRoot.querySelector("#searchInput");
    const searchButton = this.shadowRoot.querySelector("#searchButton");
    searchButton?.addEventListener("click", () => this._search());
    input?.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" && this._suggestionsOpen) {
        event.preventDefault();
        this._moveSuggestion(1);
      } else if (event.key === "ArrowUp" && this._suggestionsOpen) {
        event.preventDefault();
        this._moveSuggestion(-1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (this._suggestionsOpen && this._activeSuggestion >= 0) {
          this._selectSuggestion(this._activeSuggestion);
        } else {
          this._search();
        }
      } else if (event.key === "Escape") {
        this._closeSuggestions(false);
      }
    });
    input?.addEventListener("input", (event) => {
      this._scheduleSuggestions(event.target.value);
    });
    input?.addEventListener("focus", () => {
      if (this._config.live_suggestions && this._suggestions.length && this._query.trim().length >= 2) {
        this._suggestionsOpen = true;
        this._renderSuggestions();
      }
    });
    input?.addEventListener("blur", () => {
      setTimeout(() => this._closeSuggestions(false), 140);
    });

    this.shadowRoot.querySelectorAll(".ratings").forEach(box => {
      const item = this._results[Number(box.dataset.index)];
      box.onclick = event => {
        if (event.target.closest(".load-ratings")) this._loadRatings(item);
      };
      if (this._results.length === 1 && !item.ratingsFailed) this._loadRatings(item);
    });
    this._renderSuggestions();
    this._renderPopular("movie");
    this._renderPopular("tv");

    this.shadowRoot.querySelectorAll(".filter").forEach((button) => {
      button.addEventListener("click", () => {
        this._filter = button.dataset.filter;
        this._render();
        this.shadowRoot.querySelector('.filter[aria-pressed="true"]')?.focus();
      });
    });

    this.shadowRoot.querySelectorAll("button.request").forEach((button) => {
      button.addEventListener("click", () => {
        const item = this._results[Number(button.dataset.index)];
        if (item) this._openRequest(item);
      });
    });
  }
}

class SeerrSearchCardEditor extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      fieldset { margin:16px 0; border:1px solid var(--divider-color); border-radius:8px; }
      label { display:grid; gap:4px; margin:8px 0; }
      select { padding:8px; width:100%; font:inherit; color:var(--primary-text-color);
        background:var(--card-background-color); }
    </style><ha-form></ha-form><div class="defaults"></div>`;
    this.form = root.querySelector("ha-form");
    const {schema, computeLabel} = SeerrSearchCard.editorForm();
    this.form.schema = schema;
    this.form.computeLabel = computeLabel;
    this.form.addEventListener("value-changed", event => {
      event.stopPropagation();
      this._save({ ...this._config, ...event.detail.value });
    });
    this._groups = {};
    for (const [type, title] of [["movie", "Movie defaults (Radarr)"], ["tv", "TV defaults (Sonarr)"]]) {
      const group = document.createElement("fieldset");
      group.innerHTML = `<legend>${title}</legend><label>Quality profile<select name="quality_profile"></select></label>
        <label>Root folder<select name="root_folder"></select></label><small role="status"></small>`;
      root.querySelector(".defaults").append(group);
      this._groups[type] = group;
      group.onchange = event => {
        const key = type + "_" + event.target.name;
        const config = { ...this._config };
        if (event.target.value) config[key] = event.target.value;
        else delete config[key];
        this._save(config);
      };
    }
  }

  _save(config) {
    this.setConfig(config);
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  set hass(value) {
    this.form.hass = value;
    this._hass = value;
    this._sync();
  }

  setConfig(config) {
    this._config = config;
    this.form.data = config;
    this._sync();
    for (const type of Object.keys(this._groups)) this._draw(type);
  }

  _sync() {
    if (!this._hass || !this._config) return;
    const mode = Boolean(this._config.is_4k);
    if (this._mode === mode) return;
    this._mode = mode;
    this._choices = {};
    for (const type of Object.keys(this._groups)) this._load(type, this._choices, mode);
  }

  async _load(type, choices, mode) {
    this._draw(type);
    try {
      const response = await this._hass.connection.sendMessagePromise({
        type: "seerr_card/request_options", media_type: type, is_4k: mode,
      });
      choices[type] = response?.result ?? response;
    } catch {
      choices[type] = { warning: "Could not load choices from Seerr." };
    }
    if (choices === this._choices) this._draw(type);
  }

  _draw(type) {
    const group = this._groups[type];
    const choices = this._choices?.[type];
    const status = group.querySelector("small");
    status.textContent = choices ? choices.warning || "" : "Loading choices…";
    if (choices?.warning) {
      const retry = document.createElement("button");
      retry.textContent = "Retry";
      retry.onclick = () => {
        delete this._choices[type];
        this._load(type, this._choices, this._mode);
      };
      status.append(" ", retry);
    }
    for (const field of group.querySelectorAll("select")) {
      const saved = this._config[type + "_" + field.name] || "";
      const values = field.name === "root_folder" ? choices?.folders : choices?.profiles?.map(p => p.name);
      field.replaceChildren(new Option("Seerr default", ""));
      for (const value of values || []) field.add(new Option(value, value));
      if (saved && !values?.includes(saved)) field.add(new Option(saved + " (saved)", saved));
      field.value = saved;
      field.disabled = !choices;
    }
  }
}

if (!customElements.get("seerr-search-card-editor")) {
  customElements.define("seerr-search-card-editor", SeerrSearchCardEditor);
}

if (!customElements.get("seerr-search-card")) {
  customElements.define("seerr-search-card", SeerrSearchCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "seerr-search-card")) {
  window.customCards.push({
    type: "seerr-search-card",
    name: "Seerr Search Card",
    preview: false,
    description: "Search and request movies or TV shows from Seerr.",
  });
}

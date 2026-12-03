(() => {
  "use strict";

  window.COMMUNITY_MEME_BATTLE_UI = ({cache, now, send, save, isActive}) => {
    const $ = id => document.getElementById("mp-meme-" + id);
    const panel = $("game"), editor = $("editor"), gallery = $("gallery"), awards = $("awards");
    const reroll = $("reroll"), preview = $("canvas"), fields = $("fields"), style = $("style"), submit = $("submit");
    let data, busy = false, key = "", viewKey = "", draft, pictures = [], inputs = [], cards = [], observer;
    let revision = 0, saved = 0, lastSave = 0, saving = false, loading = false, failed = false;
    const details = () => ({match: data.room.match, round: data.meme.id});
    const draw = () => {
      if (pictures.length) window.COMMUNITY_MEME_DRAW(preview, pictures, draft.captions, draft.style);
    };
    function edit() { revision++; draw(); tick(); }

    function buildFields() {
      fields.replaceChildren();
      inputs = [];
      draft.captions.forEach((text, i) => {
        const group = document.createElement("fieldset"), legend = document.createElement("legend");
        group.className = "meme-caption-group";
        legend.textContent = draft.captions.length === 1 ? "Caption" : "Panel " + (i + 1);
        group.appendChild(legend);
        for (const position of ["top", "bottom"]) {
          const label = document.createElement("label"), input = document.createElement("textarea");
          label.textContent = position === "top" ? "Top text" : "Bottom text";
          input.rows = 2;
          input.maxLength = 180;
          input.value = text[position];
          input.setAttribute("aria-label", (draft.captions.length === 1 ? "Meme" : "Panel " + (i + 1)) + " " + position + " text");
          input.addEventListener("input", () => { text[position] = input.value; edit(); });
          label.appendChild(input);
          group.appendChild(label);
          inputs.push(input);
        }
        fields.appendChild(group);
      });
    }

    function decode(frames) {
      return Promise.all(frames.map(async frame => {
        const image = new Image();
        image.src = await cache.load(frame);
        await image.decode();
        return image;
      }));
    }
    async function loadPreview() {
      if (loading || !data?.meme.frames.length) return;
      const current = viewKey;
      loading = true;
      failed = false;
      tick();
      try {
        const images = await decode(data.meme.frames);
        if (viewKey !== current) return;
        pictures = images;
        draw();
      } catch (_) {
        if (viewKey === current) failed = true;
      } finally {
        if (viewKey === current) {
          loading = false;
          tick();
        }
      }
    }
    async function loadCard(card) {
      if (card.loading || card.ready) return;
      const current = viewKey;
      card.loading = true;
      card.status.textContent = "Loading images…";
      card.retry.hidden = true;
      try {
        const images = await decode(card.entry.frames);
        if (viewKey !== current) return;
        window.COMMUNITY_MEME_DRAW(card.canvas, images, card.entry.captions, card.entry.style);
        card.ready = true;
        card.status.textContent = "";
      } catch (_) {
        if (viewKey !== current) return;
        card.status.textContent = "Images could not load.";
        card.retry.hidden = false;
      } finally {
        card.loading = false;
        if (viewKey === current) tick();
      }
    }

    function buildGallery(container, entries, phase, lazy = false) {
      container.replaceChildren();
      entries.forEach((entry, i) => {
        const article = document.createElement("article"), heading = document.createElement("h4");
        const canvas = document.createElement("canvas"), actions = document.createElement("div");
        const status = document.createElement("p"), retry = document.createElement("button");
        article.className = "mp-meme-entry";
        const index = phase === "vote" ? data.meme.presented : i + 1;
        heading.textContent = phase === "award"
          ? entry.author + " · Round " + entry.round + " · " + entry.favorites + (entry.favorites === 1 ? " favorite" : " favorites")
          : phase === "review" ? entry.author + " · " + (entry.points > 0 ? "+" : "") + entry.points + " points"
            + (entry.favorites ? " · " + entry.favorites + (entry.favorites === 1 ? " favorite" : " favorites") : "")
          : "Meme " + index + (entry.mine ? " (yours)" : "");
        canvas.className = "mp-meme-canvas";
        canvas.setAttribute("aria-label", heading.textContent);
        status.className = "mp-meme-entry-status";
        retry.type = "button";
        retry.className = "mp-button secondary";
        retry.textContent = "Retry loading images";
        retry.hidden = true;
        article.append(heading, canvas, actions, status, retry);
        const card = {entry, canvas, status, retry, buttons: [], ready: false, loading: false};
        retry.addEventListener("click", () => {
          entry.frames.forEach(frame => { if (!cache.ready(frame)) cache.forget(frame); });
          loadCard(card);
        });
        if ((phase === "vote" || phase === "favorite") && !entry.mine) {
          actions.className = "mp-meme-ratings";
          const options = phase === "favorite" ? [[null, "Choose favorite"]] : [[1, "Like"], [0, "Neutral"], [-1, "Dislike"]];
          for (const [value, label] of options) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "mp-button secondary";
            button.textContent = label;
            button.setAttribute("aria-label", label + (phase === "favorite" ? ", meme " : " meme ") + index);
            button.addEventListener("click", () => send(phase === "favorite" ? "meme-favorite" : "meme-vote",
              {...details(), meme: entry.id, ...(phase === "vote" ? {value} : {})}));
            actions.appendChild(button);
            card.buttons.push({button, value});
          }
        }
        container.appendChild(article);
        cards.push(card);
        if (lazy && observer) {
          article.loadMeme = () => loadCard(card);
          observer.observe(article);
        } else loadCard(card);
      });
      if (!entries.length && phase === "review") {
        const empty = document.createElement("p");
        empty.textContent = "No memes this round.";
        container.appendChild(empty);
      }
    }

    function clear() {
      key = viewKey = "";
      data = draft = null;
      pictures = inputs = cards = [];
      loading = failed = saving = false;
      revision = saved = lastSave = 0;
      observer?.disconnect();
      cache.clear();
      fields.replaceChildren();
      gallery.replaceChildren();
      awards.replaceChildren();
      panel.hidden = true;
    }
    function render(next, working) {
      data = next;
      busy = working;
      const m = data?.meme;
      if (!m || data.room.phase === "waiting") {
        if (key) clear();
        return;
      }
      panel.hidden = false;
      const upcoming = m.id + ":" + m.phase + ":" + m.presented + ":" + data.room.phase + ":" + (m.frames[0]?.token ?? "");
      if (upcoming !== viewKey) {
        viewKey = upcoming;
        cache.clear();
        observer?.disconnect();
        observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(items => {
          for (const item of items) if (item.isIntersecting) {
            observer.unobserve(item.target);
            item.target.loadMeme();
          }
        }, {rootMargin: "200px"}) : null;
        loading = failed = false;
        cards = [];
        gallery.classList.toggle("mp-meme-presentation", m.phase === "vote");
        if (m.phase === "create") {
          gallery.replaceChildren();
          if (key !== m.id) {
            key = m.id;
            draft = JSON.parse(JSON.stringify(m.own));
            revision = saved = lastSave = 0;
            style.value = draft.style;
            window.COMMUNITY_SELECTS?.sync(style);
            buildFields();
          }
          pictures = [];
          preview.getContext("2d").clearRect(0, 0, preview.width, preview.height);
          saving = false;
          loadPreview();
        } else {
          if (data.room.phase === "finished") {
            buildGallery(awards, m.awards, "award", true);
            $("empty-awards").hidden = !!m.awards.length;
            const results = $("round-results");
            results.replaceChildren();
            for (const round of m.rounds) {
              const item = document.createElement("li");
              item.textContent = round.winners.map(entry => entry.author + " (" + entry.points + ")").join(", ") || "No memes";
              results.appendChild(item);
            }
          }
          buildGallery(gallery, m.entries, m.phase);
        }
      }
      const titles = {create: "Create your meme", vote: "Rate meme " + m.presented + " / " + m.entryCount,
        favorite: "Choose your favorite", review: "Round results"};
      $("phase").textContent = titles[m.phase] + " · Round " + m.number + " / " + m.total;
      editor.hidden = m.phase !== "create";
      gallery.hidden = m.phase === "create";
      $("results").hidden = data.room.phase !== "finished";
      tick();
    }

    function tick() {
      if (!data?.meme || panel.hidden) return;
      const m = data.meme, t = now(), running = data.room.phase === "playing", countdown = t < m.startsAt;
      const inTime = isActive() && running && !countdown && t < m.endsAt;
      const editable = inTime && m.phase === "create" && !m.submitted;
      $("clock").textContent = !running ? "Game over" : countdown ? "Starting in " + Math.ceil((m.startsAt - t) / 1000)
        : Math.max(0, Math.ceil((m.endsAt - t) / 1000)) + "s";
      inputs.forEach(input => input.disabled = !editable);
      style.disabled = !editable;
      submit.disabled = busy || !editable || !pictures.length || !draft?.captions.some(text => text.top.trim() || text.bottom.trim());
      reroll.hidden = !data.room.settings.memeReroll || m.phase !== "create";
      reroll.disabled = busy || !editable || m.rerollsLeft <= 0;
      reroll.textContent = "Reroll (" + m.rerollsLeft + " left)";
      submit.textContent = m.submitted ? "Submitted" : "Submit meme";
      for (const card of cards) {
        for (const {button, value} of card.buttons) {
          const rating = m.votes[card.entry.id];
          button.disabled = busy || !inTime || !card.ready || (value === null ? !!m.favorite : rating !== undefined);
          button.setAttribute("aria-pressed", String(value === null ? m.favorite === card.entry.id : rating === value));
        }
      }
      $("retry").hidden = !failed;
      const message = failed ? "Images could not load." : loading ? "Loading images…"
        : m.phase === "create" ? m.submitted ? "Meme submitted. Waiting for the others…" : m.submittedCount + " / " + m.playerCount + " memes submitted"
        : m.phase === "vote" ? m.entries[0]?.mine ? "The others are rating your meme." : "Rate this meme before the timer ends."
        : m.phase === "favorite" ? m.favorite ? "Favorite submitted." : "Choose one favorite. This vote is separate from ratings."
        : running ? (m.number < m.total ? "Next round shortly…" : "Final scores shortly…") : "";
      if ($("status").textContent !== message) $("status").textContent = message;
      if (editable && !busy && !saving && revision !== saved && (t - lastSave >= 2000 || m.endsAt - t < 1000)) {
        const current = viewKey, rev = revision;
        lastSave = t;
        saving = true;
        save({...details(), captions: JSON.parse(JSON.stringify(draft.captions)), style: draft.style})
          .then(ok => { if (viewKey === current && ok) saved = rev; })
          .finally(() => { if (viewKey === current) saving = false; });
      }
    }

    style.addEventListener("change", () => { if (draft) { draft.style = style.value; edit(); } });
    reroll.addEventListener("click", () => {
      if (!reroll.disabled && data?.meme.frames[0]) send("meme-reroll", {...details(), frame: data.meme.frames[0].token});
    });
    submit.addEventListener("click", () => { if (!submit.disabled) send("meme-submit", {...details(), ...draft}); });
    $("retry").addEventListener("click", () => {
      data.meme.frames.forEach(frame => { if (!cache.ready(frame)) cache.forget(frame); });
      loadPreview();
    });
    return {render, tick, clear};
  };
})();

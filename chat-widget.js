/*
 * SearchPoint floating chat widget.
 * Configure the bot endpoint BEFORE this script loads, e.g.:
 *   window.SEARCHPOINT_CHAT_API = "https://your-bot-host";
 * or via <meta name="searchpoint-chat-api" content="https://...">.
 * On localhost it defaults to http://localhost:8080. The endpoint must expose
 * POST /api/chat (SSE) and GET /api/chat/history, both using the session cookie.
 * Leave it empty while the bot is not deployed: the widget stays visible and
 * explains that chat is not connected yet instead of firing failing requests.
 */
(function () {
  "use strict";

  function init() {
    if (document.querySelector(".sp-chat")) return;
    window.__searchpointChatWidget = true;

  var meta = document.querySelector('meta[name="searchpoint-chat-api"]');
  var configuredBase =
    window.SEARCHPOINT_CHAT_API || (meta && meta.content) || "";
  if (!configuredBase && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) {
    configuredBase = "http://localhost:8080";
  }
  var API_BASE = String(configuredBase).replace(/\/+$/, "");
  var MAX_LENGTH = 500;
  var TIMEOUT_MS = 60000;

  var STRINGS = {
    en: {
      title: "SearchPoint Assistant",
      online: "Online · Ask us anything",
      offline: "Not connected yet",
      fabOpen: "Open chat",
      fabClose: "Close chat",
      close: "Close chat",
      placeholder: "Type your question…",
      send: "Send message",
      welcome:
        "Hi! 👋 Ask me about SearchPoint, its features, or how it works.",
      unavailable:
        "Chat is not connected yet — the bot endpoint hasn’t been configured. Come back soon!",
      error: "Something went wrong. Please try again.",
      retry: "Retry",
      historyError: "Couldn’t load the conversation history.",
      faqTrigger: "Still have more questions?",
      faqClose: "Close chat"
    },
    id: {
      title: "Asisten SearchPoint",
      online: "Online · Tanya apa saja",
      offline: "Belum terhubung",
      fabOpen: "Buka chat",
      fabClose: "Tutup chat",
      close: "Tutup chat",
      placeholder: "Tulis pertanyaan kamu…",
      send: "Kirim pesan",
      welcome:
        "Hai! 👋 Tanya saya soal SearchPoint, fiturnya, atau cara kerjanya.",
      unavailable:
        "Chat belum terhubung — endpoint bot belum dikonfigurasi. Nanti ya!",
      error: "Ada kendala. Silakan coba lagi.",
      retry: "Coba lagi",
      historyError: "Riwayat percakapan gagal dimuat.",
      faqTrigger: "Masih punya pertanyaan?",
      faqClose: "Tutup chat"
    }
  };

  function detectLang() {
    var explicit = window.SEARCHPOINT_CHAT_LANG;
    if (explicit) return /^id/i.test(String(explicit)) ? "id" : "en";
    var scoped =
      document.querySelector(".sp-landing[lang]") ||
      document.documentElement;
    var lang =
      scoped.getAttribute("lang") ||
      scoped.getAttribute("data-lang") ||
      document.documentElement.lang ||
      "";
    return /^id/i.test(lang) ? "id" : "en";
  }

  var lang = detectLang();
  var isOffline = !API_BASE;
  var historyRequested = false;
  var pendingController = null;
  var faqTrigger = null;

  function t(key) {
    return (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
  }

  function el(tag, className, attrs) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        node.setAttribute(key, attrs[key]);
      });
    }
    return node;
  }

  var ICONS = {
    chat:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20l1.2-4.3A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z"/></svg>',
    spark:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 17.5 19.7 19l1.3.7-1.3.7L19 22l-.7-1.6-1.3-.7 1.3-.7.7-1.5Z"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    send:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 16-8-6 16-2.5-6.5L4 12Z"/></svg>'
  };

  // Static markup only — dynamic content is always inserted via textContent or
  // the sanitizer below.
  var root = el("div", "sp-chat");
  root.innerHTML =
    '<button class="sp-chat__fab" type="button" data-open="false" aria-controls="sp-chat-panel">' +
    ICONS.chat +
    '<span class="sp-chat__fab-dot"></span></button>' +
    '<section class="sp-chat__panel" id="sp-chat-panel" role="dialog" aria-modal="false" data-open="false">' +
    '<header class="sp-chat__header">' +
    '<div class="sp-chat__avatar">' + ICONS.spark + "</div>" +
    '<div class="sp-chat__head-text"><strong data-i18n="title"></strong><span data-i18n="status"></span></div>' +
    '<button class="sp-chat__close" type="button">' + ICONS.close + "</button>" +
    "</header>" +
    '<div class="sp-chat__messages" role="log" aria-live="polite" aria-relevant="additions text"></div>' +
    '<form class="sp-chat__composer">' +
    '<textarea class="sp-chat__input" rows="1" maxlength="' + MAX_LENGTH + '"></textarea>' +
    '<button class="sp-chat__send" type="submit">' + ICONS.send + "</button>" +
    "</form></section>";
  document.body.appendChild(root);

  var fab = root.querySelector(".sp-chat__fab");
  var panel = root.querySelector(".sp-chat__panel");
  var closeBtn = root.querySelector(".sp-chat__close");
  var messages = root.querySelector(".sp-chat__messages");
  var form = root.querySelector(".sp-chat__composer");
  var input = root.querySelector(".sp-chat__input");
  var sendBtn = root.querySelector(".sp-chat__send");

  var faqSection = document.getElementById("faq");
  faqTrigger = faqSection ? faqSection.querySelector(".sp-chat__faq-trigger") : null;
  if (faqSection && !faqTrigger) {
    var cta = el("div", "sp-chat__faq-cta");
    faqTrigger = el("button", "sp-chat__faq-trigger", { type: "button" });
    faqTrigger.innerHTML = ICONS.chat;
    cta.appendChild(faqTrigger);
    faqSection.appendChild(cta);
  }
  if (faqTrigger) {
    if (!faqTrigger.querySelector("[data-chat-label]")) {
      var triggerLabel = el("span");
      triggerLabel.setAttribute("data-chat-label", "");
      faqTrigger.appendChild(triggerLabel);
    }
    faqTrigger.addEventListener("click", function () {
      setOpen(panel.getAttribute("data-open") !== "true");
    });
  }

  var ALLOWED_TAGS = {
    P: true, BR: true, STRONG: true, B: true, EM: true, I: true,
    U: true, UL: true, OL: true, LI: true, CODE: true, PRE: true,
    BLOCKQUOTE: true, HR: true, SPAN: true,
    H1: true, H2: true, H3: true, H4: true, H5: true, H6: true,
    A: true, TABLE: true, THEAD: true, TBODY: true, TR: true,
    TH: true, TD: true
  };

  function sanitize(html) {
    var doc = new DOMParser().parseFromString(
      '<div id="sp-chat-sanitize">' + String(html) + "</div>",
      "text/html"
    );
    var container = doc.getElementById("sp-chat-sanitize");
    function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (child) {
        if (child.nodeType === 3) return;
        if (child.nodeType !== 1) {
          child.parentNode.removeChild(child);
          return;
        }
        var tag = child.tagName.toUpperCase();
        if (!ALLOWED_TAGS[tag]) {
          child.parentNode.replaceChild(
            doc.createTextNode(child.textContent || ""),
            child
          );
          return;
        }
        Array.prototype.slice.call(child.attributes).forEach(function (attr) {
          var name = attr.name.toLowerCase();
          var keep =
            tag === "A" &&
            name === "href" &&
            /^(https?:|mailto:|\/|#)/i.test(attr.value.trim());
          if (keep) {
            child.setAttribute("target", "_blank");
            child.setAttribute("rel", "noopener noreferrer");
          } else {
            child.removeAttribute(attr.name);
          }
        });
        walk(child);
      });
    }
    walk(container);
    return container.innerHTML;
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function inlineMarkdown(text) {
    var links = [];
    var out = escapeHtml(text);
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (match, label, url) {
      links.push('<a href="' + url + '">' + label + "</a>");
      return "@@LINK" + (links.length - 1) + "@@";
    });
    out = out.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, function (match, prefix, url) {
      return prefix + '<a href="' + url + '">' + url + "</a>";
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    return out.replace(/@@LINK(\d+)@@/g, function (match, index) {
      return links[Number(index)] || match;
    });
  }

  function markdownToHtml(text) {
    var lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    var html = [];
    var listOpen = false;
    lines.forEach(function (line) {
      var trimmed = line.trim();
      var item = trimmed.match(/^[-*]\s+(.*)$/);
      if (item) {
        if (!listOpen) {
          html.push("<ul>");
          listOpen = true;
        }
        html.push("<li>" + inlineMarkdown(item[1]) + "</li>");
        return;
      }
      if (listOpen) {
        html.push("</ul>");
        listOpen = false;
      }
      if (!trimmed) return;
      html.push("<p>" + inlineMarkdown(trimmed) + "</p>");
    });
    if (listOpen) html.push("</ul>");
    return html.join("");
  }

  function renderMarkdown(node, text) {
    node.innerHTML = sanitize(markdownToHtml(text));
    scrollToBottom();
  }

  function scrollToBottom() {
    messages.scrollTop = messages.scrollHeight;
  }

  function addMessage(role, text, isHtml) {
    var row = el("div", "sp-chat__row sp-chat__row--" + role);
    var bubble = el("div", "sp-chat__bubble");
    if (isHtml) bubble.innerHTML = sanitize(text);
    else bubble.textContent = text;
    row.appendChild(bubble);
    messages.appendChild(row);
    scrollToBottom();
    return row;
  }

  function addNotice(text, retryText, onRetry) {
    var notice = el("div", "sp-chat__notice");
    notice.textContent = text;
    if (onRetry) {
      var retry = el("button", "sp-chat__retry", { type: "button" });
      retry.textContent = retryText || t("retry");
      retry.addEventListener("click", function () {
        notice.remove();
        onRetry();
      });
      notice.appendChild(document.createElement("br"));
      notice.appendChild(retry);
    }
    messages.appendChild(notice);
    scrollToBottom();
  }

  var typingRow = null;

  function setTyping(on) {
    if (on && !typingRow) {
      typingRow = addMessage("bot", "");
      var dots = el("span", "sp-chat__typing", {
        role: "status",
        "aria-label": t("welcome")
      });
      dots.innerHTML = "<i></i><i></i><i></i>";
      typingRow.querySelector(".sp-chat__bubble").appendChild(dots);
      scrollToBottom();
    } else if (!on && typingRow) {
      typingRow.remove();
      typingRow = null;
    }
  }

  function setOpen(open) {
    panel.setAttribute("data-open", open ? "true" : "false");
    fab.setAttribute("data-open", open ? "true" : "false");
    fab.setAttribute("aria-expanded", open ? "true" : "false");
    fab.setAttribute("aria-label", open ? t("fabClose") : t("fabOpen"));
    if (faqTrigger) {
      faqTrigger.setAttribute("aria-expanded", open ? "true" : "false");
      var label = faqTrigger.querySelector("[data-chat-label]");
      if (label) label.textContent = open ? t("faqClose") : t("faqTrigger");
    }
    if (open) {
      if (!historyRequested) {
        historyRequested = true;
        loadHistory();
      }
      window.setTimeout(function () { input.focus(); }, 220);
    } else if (faqTrigger) {
      faqTrigger.focus();
    }
  }

  function applyI18n() {
    lang = detectLang();
    root.querySelectorAll("[data-i18n]").forEach(function (node) {
      var key = node.getAttribute("data-i18n");
      node.textContent = key === "status"
        ? t(isOffline ? "offline" : "online")
        : t(key);
    });
    input.placeholder = t("placeholder");
    input.disabled = isOffline;
    input.title = isOffline ? t("unavailable") : "";
    sendBtn.disabled = isOffline;
    sendBtn.setAttribute("aria-label", t("send"));
    closeBtn.setAttribute("aria-label", t("close"));
    fab.setAttribute("aria-label", panel.getAttribute("data-open") === "true"
      ? t("fabClose") : t("fabOpen"));
    if (faqTrigger) {
      var label = faqTrigger.querySelector("[data-chat-label]");
      if (label) {
        label.textContent = panel.getAttribute("data-open") === "true"
          ? t("faqClose") : t("faqTrigger");
      }
      faqTrigger.setAttribute("aria-label", label ? label.textContent : t("faqTrigger"));
    }
    messages.setAttribute("aria-label", t("title"));
  }

  function request(url, options) {
    var controller = new AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
    pendingController = controller;
    return fetch(url, Object.assign({
      credentials: "include",
      signal: controller.signal
    }, options || {}))
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .finally(function () {
        window.clearTimeout(timer);
        if (pendingController === controller) pendingController = null;
      });
  }

  function loadHistory() {
    if (isOffline) return;
    request(API_BASE + "/api/chat/history")
      .then(function (data) {
        var items = (data && data.messages) || [];
        if (!items.length) return;
        messages.textContent = "";
        items.forEach(function (item) {
          if (item.role === "user") addMessage("user", item.content, false);
          if (item.role === "assistant") addMessage("bot", markdownToHtml(item.content), true);
        });
      })
      .catch(function () {
        addNotice(t("historyError"));
      });
  }

  function parseSSE(raw, onDelta, onDone, onError) {
    var eventName = "";
    var payloadText = "";
    raw.split("\n").forEach(function (line) {
      if (line.indexOf("event:") === 0) eventName = line.slice(6).trim();
      else if (line.indexOf("data:") === 0) {
        payloadText += (payloadText ? "\n" : "") + line.slice(5).trim();
      }
    });
    if (!payloadText || payloadText === "[DONE]") return;
    var payload;
    try {
      payload = JSON.parse(payloadText);
    } catch (err) {
      return;
    }
    if (eventName === "error") {
      onError(payload.message);
      return;
    }
    if (typeof payload.delta === "string") {
      onDelta(payload.delta);
      return;
    }
    if (payload.done) onDone(payload.reply);
  }

  function send(text) {
    var message = String(text || "").trim().slice(0, MAX_LENGTH);
    if (!message || isOffline) return;
    addMessage("user", message, false);
    input.value = "";
    autoGrow();
    setTyping(true);
    sendBtn.disabled = true;

    var controller = new AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
    pendingController = controller;

    fetch(API_BASE + "/api/chat", {
      method: "POST",
      credentials: "include",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Accept": "text/event-stream"
      },
      body: JSON.stringify({ message: message, stream: true })
    })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        if (!response.body) throw new Error("No stream");
        var reader = response.body.getReader();
        var decoder = new TextDecoder();
        var buffer = "";
        var bubble = null;
        var answer = "";
        var failed = false;

        function onDelta(delta) {
          if (!bubble) {
            setTyping(false);
            bubble = addMessage("bot", "", false);
          }
          answer += delta;
          renderMarkdown(bubble.querySelector(".sp-chat__bubble"), answer);
        }
        function onDone(reply) {
          setTyping(false);
          if (reply) {
            answer = reply;
            if (!bubble) bubble = addMessage("bot", "", false);
            renderMarkdown(bubble.querySelector(".sp-chat__bubble"), answer);
          }
          bubble = null;
        }
        function onError(reason) {
          failed = true;
          setTyping(false);
          addNotice(reason || t("error"), t("retry"), function () { send(message); });
        }

        function pump() {
          return reader.read().then(function (result) {
            if (result.done) {
              var tail = buffer + decoder.decode();
              if (tail.trim()) parseSSE(tail, onDelta, onDone, onError);
              if (!answer && !failed) addMessage("bot", t("error"), false);
              return;
            }
            buffer += decoder.decode(result.value, { stream: true });
            var chunks = buffer.split("\n\n");
            buffer = chunks.pop();
            chunks.forEach(function (chunk) {
              parseSSE(chunk, onDelta, onDone, onError);
            });
            return pump();
          });
        }
        return pump();
      })
      .catch(function (err) {
        setTyping(false);
        if (err && err.name === "AbortError") return;
        addNotice(t("error"), t("retry"), function () { send(message); });
      })
      .finally(function () {
        window.clearTimeout(timer);
        if (pendingController === controller) pendingController = null;
        sendBtn.disabled = false;
        input.focus();
      });
  }

  function autoGrow() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 112) + "px";
  }

  fab.addEventListener("click", function () {
    setOpen(panel.getAttribute("data-open") !== "true");
  });
  closeBtn.addEventListener("click", function () { setOpen(false); });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && panel.getAttribute("data-open") === "true") {
      setOpen(false);
    }
  });
  document.addEventListener("pointerdown", function (event) {
    if (panel.getAttribute("data-open") !== "true") return;
    if (panel.contains(event.target) || fab.contains(event.target)) return;
    if (faqTrigger && faqTrigger.contains(event.target)) return;
    setOpen(false);
  });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    send(input.value);
  });
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send(input.value);
    }
  });

  applyI18n();
  addMessage("bot", t("welcome"), false);
  if (isOffline) addNotice(t("unavailable"));

  var observer = new MutationObserver(function () {
    var next = detectLang();
    if (next !== lang) applyI18n();
  });
  var langSource = document.querySelector(".sp-landing") || document.documentElement;
  observer.observe(langSource, { attributes: true, attributeFilter: ["lang", "data-lang"] });
  if (langSource !== document.documentElement) {
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"]
    });
  }
  }

  init();
  window.addEventListener("load", function () {
    window.setTimeout(init, 0);
  });
})();

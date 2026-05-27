/* =============================================
   BABYFOLIO AI — Frontend Logic
   ============================================= */
(function() {
  'use strict';

  // ---- Simple Markdown Parser ----
  function renderMarkdown(text) {
    if (!text) return '';
    var html = text
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/^## (.+)$/gm, '<h2>$1</h2>')
      .replace(/^# (.+)$/gm, '<h2>$1</h2>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/^---$/gm, '<hr>')
      .replace(/^- (.+)$/gm, '<li>$1</li>')
      .replace(/^\d+\. (.+)$/gm, '<li>$1</li>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>');

    html = html.replace(/(<li>.*?<\/li>(<br>)?)+/g, function(match) {
      return '<ul>' + match.replace(/<br>/g, '') + '</ul>';
    });

    return '<p>' + html + '</p>';
  }

  // ---- Skeleton Loader HTML ----
  function createSkeletonLoader(type) {
    if (type === 'report') {
      return '<div class="ai-loading"><div class="ai-loading-skeleton">' +
        '<div class="skeleton skeleton-title"></div>' +
        '<div class="skeleton skeleton-text" style="width:90%"></div>' +
        '<div class="skeleton skeleton-text" style="width:100%"></div>' +
        '<div class="skeleton skeleton-text" style="width:75%"></div>' +
        '<div style="height:var(--sp-3)"></div>' +
        '<div class="skeleton skeleton-text" style="width:85%"></div>' +
        '<div class="skeleton skeleton-text" style="width:95%"></div>' +
        '<div class="skeleton skeleton-text" style="width:60%"></div>' +
      '</div></div>';
    }
    if (type === 'cards') {
      return '<div class="ai-loading"><div class="ai-loading-skeleton" style="display:grid; grid-template-columns: 1fr 1fr; gap:var(--sp-2);">' +
        '<div class="skeleton skeleton-block" style="height:120px;"></div>' +
        '<div class="skeleton skeleton-block" style="height:120px;"></div>' +
        '<div class="skeleton skeleton-block" style="height:120px;"></div>' +
        '<div class="skeleton skeleton-block" style="height:120px;"></div>' +
      '</div></div>';
    }
    return '<div class="ai-loading"><div class="ai-loading-spinner"></div></div>';
  }

  // ---- Chat Widget ----
  var chatHistory = [];
  var isTyping = false;

  var STARTER_PROMPTS = [
    'What narratives are trending?',
    'Are we in a bull or bear market?',
    'Any airdrops worth watching?',
    'Summarize today\'s crypto news',
    'What cryptos are worth looking into?',
    'How has BTC performed this month?'
  ];

  function initChatWidget() {
    var widget = document.getElementById('bfai-widget');
    var toggle = document.getElementById('bfai-toggle');
    var messages = document.getElementById('bfai-messages');
    var input = document.getElementById('bfai-input');
    var sendBtn = document.getElementById('bfai-send');
    var starters = document.getElementById('bfai-starters');

    if (!widget || !toggle) return;

    toggle.addEventListener('click', function() {
      var isOpen = widget.classList.toggle('open');
      toggle.classList.toggle('open', isOpen);
      if (isOpen && input) input.focus();
    });

    function sendMessage(text) {
      if (!text || isTyping) return;
      text = text.trim();
      if (!text) return;

      if (starters) starters.style.display = 'none';
      appendMessage('user', text);
      chatHistory.push({ role: 'user', content: text });
      if (input) { input.value = ''; input.style.height = 'auto'; }
      showTyping();

      fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: chatHistory.slice(-10)
        })
      })
      .then(function(res) {
        if (!res.ok) {
          if (res.status === 0 || res.status >= 502) {
            throw { type: 'network', message: 'HTTP ' + res.status };
          }
          return res.json().then(function(data) {
            if (data && data.response) return data;
            throw { type: 'server', message: 'HTTP ' + res.status };
          }).catch(function(parseErr) {
            if (parseErr.type) throw parseErr;
            throw { type: 'server', message: 'HTTP ' + res.status };
          });
        }
        return res.json();
      })
      .then(function(data) {
        hideTyping();
        var response = data.response || 'Babyfolio AI is available to help with crypto prices, market analysis, narratives, airdrops, news, and historical performance. Try asking a specific question!';
        appendMessage('assistant', response);
        chatHistory.push({ role: 'assistant', content: response });
      })
      .catch(function(err) {
        hideTyping();
        console.error('Chat API error:', err);
        var isNetworkError = !err.type || err.type === 'network' ||
          (err.message && (err.message.indexOf('Failed to fetch') >= 0 || err.message.indexOf('NetworkError') >= 0 || err.message.indexOf('ERR_') >= 0));
        if (isNetworkError) {
          appendMessage('assistant', 'Connection error — please check your network and try again.');
        } else {
          appendMessage('assistant', 'Babyfolio AI hit a temporary issue. Try rephrasing your question or asking something like "What is Bitcoin\'s price?" or "What narratives are trending?"');
        }
      });
    }

    if (sendBtn) {
      sendBtn.addEventListener('click', function() {
        sendMessage(input.value);
      });
    }

    if (input) {
      input.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage(input.value);
        }
      });
      input.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 100) + 'px';
      });
    }

    if (starters) {
      STARTER_PROMPTS.forEach(function(prompt) {
        var btn = document.createElement('button');
        btn.className = 'bfai-starter';
        btn.textContent = prompt;
        btn.addEventListener('click', function() { sendMessage(prompt); });
        starters.appendChild(btn);
      });
    }
  }

  function appendMessage(role, content) {
    var messages = document.getElementById('bfai-messages');
    if (!messages) return;
    var div = document.createElement('div');
    div.className = 'bfai-msg ' + role;
    div.innerHTML = role === 'assistant' ? renderMarkdown(content) : escapeHtml(content);
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  function showTyping() {
    isTyping = true;
    var messages = document.getElementById('bfai-messages');
    var sendBtn = document.getElementById('bfai-send');
    if (sendBtn) sendBtn.disabled = true;
    if (!messages) return;
    var div = document.createElement('div');
    div.className = 'bfai-typing';
    div.id = 'bfai-typing-indicator';
    div.innerHTML = '<span></span><span></span><span></span>';
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  function hideTyping() {
    isTyping = false;
    var sendBtn = document.getElementById('bfai-send');
    if (sendBtn) sendBtn.disabled = false;
    var indicator = document.getElementById('bfai-typing-indicator');
    if (indicator) indicator.remove();
  }

  function escapeHtml(text) {
    var div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // ---- AI Hub Dashboard ----
  function initAIHub() {
    var tabs = document.querySelectorAll('.ai-hub-tab');
    var panels = document.querySelectorAll('.ai-hub-panel');

    tabs.forEach(function(tab) {
      tab.addEventListener('click', function() {
        var target = this.getAttribute('data-tab');
        tabs.forEach(function(t) { t.classList.remove('active'); });
        panels.forEach(function(p) { p.classList.remove('active'); });
        this.classList.add('active');
        var targetPanel = document.getElementById('ai-panel-' + target);
        if (targetPanel) targetPanel.classList.add('active');

        if (target === 'report') loadDailyReport();
        if (target === 'prices') loadMarketPrices();
        if (target === 'airdrops') loadAirdrops();
        if (target === 'narratives') loadNarratives();
      });
    });

    loadDailyReport();
  }

  // ---- Market Prices (live via shared MarketData hook) ----
  var pricesSubscribed = false;
  function loadMarketPrices() {
    if (pricesSubscribed) return;
    pricesSubscribed = true;
    if (window.MarketData) {
      MarketData.subscribe(renderMarketPrices);
    }
  }

  function renderMarketPrices(state) {
    var container = document.getElementById('ai-prices-content');
    if (!container) return;
    var coins = state.coins;
    if (!coins || coins.length === 0) {
      if (state.error) {
        container.innerHTML = '<div class="ai-error">Failed to load market data. Will retry automatically.</div>';
      }
      return;
    }
    var top = coins.slice(0, 20);
    var html = '<div class="narrative-grid">';
    top.forEach(function(c) {
      var chg24 = c.change24h != null ? c.change24h : 0;
      var chg7d = c.change7d != null ? c.change7d : 0;
      var scoreClass = chg24 >= 0 ? 'positive' : 'negative';
      var color7d = chg7d >= 0 ? 'var(--positive)' : 'var(--negative)';
      var priceStr = c.price >= 1
        ? '$' + c.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '$' + c.price.toFixed(6);

      html += '<div class="narrative-card">';
      html += '<div class="narrative-card-header">';
      html += '<div class="narrative-card-title">' + escapeHtml(c.symbol) + ' <span style="font-weight:400;color:var(--text-muted);font-size:0.75rem;">' + escapeHtml(c.name) + '</span></div>';
      html += '<div class="narrative-momentum">';
      html += '<div class="narrative-score ' + scoreClass + '">' + (chg24 >= 0 ? '+' : '') + chg24.toFixed(1) + '%</div>';
      html += '</div></div>';
      html += '<div class="narrative-stats">';
      html += '<div><div class="narrative-stat-label">Price</div>';
      html += '<div class="narrative-stat-value">' + priceStr + '</div></div>';
      html += '<div><div class="narrative-stat-label">24h</div>';
      html += '<div class="narrative-stat-value" style="color:' + (chg24 >= 0 ? 'var(--positive)' : 'var(--negative)') + '">' + (chg24 >= 0 ? '+' : '') + chg24.toFixed(1) + '%</div></div>';
      html += '<div><div class="narrative-stat-label">7d</div>';
      html += '<div class="narrative-stat-value" style="color:' + color7d + '">' + (chg7d >= 0 ? '+' : '') + chg7d.toFixed(1) + '%</div></div>';
      html += '</div>';
      html += '</div>';
    });
    html += '</div>';
    html += '<div class="ai-disclaimer-bar">Live data from CoinGecko \u00B7 Refreshes every 60 seconds</div>';
    container.innerHTML = html;
  }

  // ---- Daily Report ----
  var reportLoaded = false;
  function loadDailyReport() {
    if (reportLoaded) return;
    var container = document.getElementById('ai-report-content');
    if (!container) return;

    container.innerHTML = createSkeletonLoader('report');

    fetch('/api/daily-report')
      .then(function(res) { return res.json(); })
      .then(function(data) {
        if (data.error) throw new Error(data.error);
        reportLoaded = true;

        var html = '<div class="report-content">' + renderMarkdown(data.fullReport) + '</div>';
        html += '<div class="report-social-box">';
        html += '<div class="report-social-title">X / Twitter Version</div>';
        html += '<div class="report-social-text" id="report-social-text">' + escapeHtml(data.socialReport) + '</div>';
        html += '<button class="report-copy-btn" onclick="copyReportToClipboard()">Copy to Clipboard</button>';
        html += '</div>';

        container.innerHTML = html;
      })
      .catch(function(err) {
        container.innerHTML = '<div class="ai-error">Failed to load daily report. Please try again later.</div>';
      });
  }

  window.copyReportToClipboard = function() {
    var el = document.getElementById('report-social-text');
    if (!el) return;
    var text = el.textContent;
    navigator.clipboard.writeText(text).then(function() {
      var btn = el.parentElement.querySelector('.report-copy-btn');
      if (btn) { btn.textContent = 'Copied!'; setTimeout(function() { btn.textContent = 'Copy to Clipboard'; }, 2000); }
    });
  };

  // ---- Airdrop Hunter ----
  var airdropsLoaded = false;
  function loadAirdrops() {
    if (airdropsLoaded) return;
    var container = document.getElementById('ai-airdrops-content');
    if (!container) return;

    container.innerHTML = createSkeletonLoader('cards');

    fetch('/api/airdrops')
      .then(function(res) { return res.json(); })
      .then(function(data) {
        if (data.error) throw new Error(data.error);
        airdropsLoaded = true;

        var html = '<div class="airdrop-grid">';
        (data.watchlist || []).forEach(function(item) {
          var statusClass = item.status.toLowerCase().replace(/[^a-z]/g, '').replace('earlywatchlist', 'early').replace('rumorunconfirmed', 'rumor');
          html += '<div class="airdrop-card">';
          html += '<div class="airdrop-card-header">';
          html += '<div><div class="airdrop-card-title">' + escapeHtml(item.project) + '</div>';
          html += '<div class="airdrop-card-eco">' + escapeHtml(item.ecosystem) + '</div></div>';
          html += '<div style="text-align:right"><span class="airdrop-status ' + statusClass + '">' + escapeHtml(item.status) + '</span>';
          if (item.confidence != null) {
            html += '<div style="font-size:0.65rem;color:var(--text-muted);margin-top:4px;">Confidence: ' + item.confidence + '/100</div>';
          }
          html += '</div>';
          html += '</div>';
          html += '<div class="airdrop-desc">' + escapeHtml(item.description) + '</div>';

          if (item.actions && item.actions.length) {
            html += '<div class="airdrop-section-title">What to Do</div><ul class="airdrop-list">';
            item.actions.forEach(function(a) { html += '<li>' + escapeHtml(a) + '</li>'; });
            html += '</ul>';
          }
          if (item.risks && item.risks.length) {
            html += '<div class="airdrop-section-title">Risks</div><ul class="airdrop-list">';
            item.risks.forEach(function(r) { html += '<li>' + escapeHtml(r) + '</li>'; });
            html += '</ul>';
          }
          if (item.signals && item.signals.length) {
            html += '<div class="airdrop-section-title">Signals</div><ul class="airdrop-list">';
            item.signals.forEach(function(s) { html += '<li>' + escapeHtml(s) + '</li>'; });
            html += '</ul>';
          }
          html += '</div>';
        });
        html += '</div>';
        html += '<div class="ai-disclaimer-bar">' + escapeHtml(data.disclaimer || '') + '</div>';
        container.innerHTML = html;
      })
      .catch(function() {
        container.innerHTML = '<div class="ai-error">Failed to load airdrop data. Please try again later.</div>';
      });
  }

  // ---- Narrative Scanner ----
  var narrativesLoaded = false;
  function loadNarratives() {
    if (narrativesLoaded) return;
    var container = document.getElementById('ai-narratives-content');
    if (!container) return;

    container.innerHTML = createSkeletonLoader('cards');

    fetch('/api/narratives')
      .then(function(res) { return res.json(); })
      .then(function(data) {
        if (data.error && (!data.narratives || data.narratives.length === 0)) throw new Error(data.error);
        narrativesLoaded = true;

        var html = '<div class="narrative-grid">';
        (data.narratives || []).forEach(function(n) {
          var scoreClass = n.momentum.score > 0 ? 'positive' : n.momentum.score < 0 ? 'negative' : 'neutral';
          var stageClass = n.momentum.stage || 'unknown';

          html += '<div class="narrative-card">';
          html += '<div class="narrative-card-header">';
          html += '<div class="narrative-card-title">' + escapeHtml(n.name) + '</div>';
          html += '<div class="narrative-momentum">';
          html += '<div class="narrative-score ' + scoreClass + '">' + (n.momentum.score > 0 ? '+' : '') + n.momentum.score + '</div>';
          html += '<span class="narrative-stage ' + stageClass + '">' + stageClass + '</span>';
          html += '</div></div>';

          if (n.momentum.avg24h != null || n.momentum.avg7d != null) {
            html += '<div class="narrative-stats">';
            if (n.momentum.avg24h != null) {
              var color24h = n.momentum.avg24h >= 0 ? 'var(--positive)' : 'var(--negative)';
              html += '<div><div class="narrative-stat-label">Avg 24h</div>';
              html += '<div class="narrative-stat-value" style="color:' + color24h + '">' + (n.momentum.avg24h >= 0 ? '+' : '') + n.momentum.avg24h + '%</div></div>';
            }
            if (n.momentum.avg7d != null) {
              var color7d = n.momentum.avg7d >= 0 ? 'var(--positive)' : 'var(--negative)';
              html += '<div><div class="narrative-stat-label">Avg 7d</div>';
              html += '<div class="narrative-stat-value" style="color:' + color7d + '">' + (n.momentum.avg7d >= 0 ? '+' : '') + n.momentum.avg7d + '%</div></div>';
            }
            html += '</div>';
          }

          if (n.topCoins && n.topCoins.length > 0) {
            html += '<div style="font-size:0.65rem;font-weight:500;color:var(--text-muted);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:6px;">Top Coins</div>';
            html += '<div style="font-size:0.775rem;color:var(--text-secondary);line-height:1.7;">';
            n.topCoins.slice(0, 3).forEach(function(c) {
              var chgColor = c.change24h != null ? (c.change24h >= 0 ? 'var(--positive)' : 'var(--negative)') : 'var(--text-muted)';
              var chg = c.change24h != null ? ' <span style="color:' + chgColor + '">(' + (c.change24h >= 0 ? '+' : '') + c.change24h.toFixed(1) + '%)</span>' : '';
              html += escapeHtml(c.symbol) + chg + ' &nbsp;&middot;&nbsp; ';
            });
            html += '</div>';
          }

          if (n.relatedTokens && n.relatedTokens.length > 0) {
            html += '<div class="narrative-tokens">';
            n.relatedTokens.forEach(function(t) {
              html += '<span class="narrative-token">' + escapeHtml(t) + '</span>';
            });
            html += '</div>';
          }
          html += '</div>';
        });
        html += '</div>';
        html += '<div class="ai-disclaimer-bar">Narrative signals are derived from market data and category performance. They represent observed momentum, not predictions. Not financial advice.</div>';
        container.innerHTML = html;
      })
      .catch(function() {
        container.innerHTML = '<div class="ai-error">Failed to load narrative data. Please try again later.</div>';
      });
  }

  // ---- Initialize on DOM ready ----
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() {
      initChatWidget();
      initAIHub();
    });
  } else {
    initChatWidget();
    initAIHub();
  }
})();

const apiBaseUrl = "";

const statusBanner = document.getElementById("statusBanner");
const scriptsGrid = document.getElementById("scriptsGrid");
const refreshButton = document.getElementById("refreshButton");
const template = document.getElementById("scriptCardTemplate");
const logsDialog = document.getElementById("logsDialog");
const dialogTitle = document.getElementById("dialogTitle");
const dialogFilename = document.getElementById("dialogFilename");
const dialogLogsOutput = document.getElementById("dialogLogsOutput");
const closeDialogButton = document.getElementById("closeDialogButton");
const dialogLoad50 = document.getElementById("dialogLoad50");
const dialogLoad200 = document.getElementById("dialogLoad200");
const dialogLoad500 = document.getElementById("dialogLoad500");

let activeDialogScript = null;
const scriptCards = new Map();

const statusLabels = {
  active: "активен",
  paused: "на паузе",
  success: "успешно",
  failed: "ошибка",
  timeout: "таймаут",
  missing: "файл не найден",
};

const scriptTranslations = {
  "availability_monitor.py": {
    name: "Мониторинг доступности",
    description: "При каждом запуске проверяет список сайтов и записывает HTTP-статусы в лог.",
  },
  "system_snapshot.py": {
    name: "Снимок системы",
    description: "Собирает метрики CPU, оперативной памяти и диска на сервере.",
  },
  "ssl_expiry_check.py": {
    name: "Проверка SSL-сертификатов",
    description: "Проверяет сроки действия SSL-сертификатов у выбранных доменов.",
  },
};

const runTypeLabels = {
  manual: "вручную",
  scheduled: "по расписанию",
};

function getDefaultTargets(filename) {
  if (filename === "ssl_expiry_check.py") {
    return ["google.com", "python.org", "stackoverflow.com"];
  }
  return ["https://www.google.com", "https://www.python.org", "https://stackoverflow.com"];
}

async function api(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    headers: {
      "Content-Type": "application/json",
    },
    ...options,
  });

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    throw new Error(errorPayload.detail || "Ошибка запроса");
  }

  return response.json();
}

function getLocalizedScript(script) {
  return scriptTranslations[script.filename] || {};
}

function formatDate(value) {
  if (!value) {
    return "никогда";
  }
  return new Date(value).toLocaleString("ru-RU");
}

function formatLogs(logs) {
  if (!logs.length) {
    return "Логов пока нет.";
  }

  return logs
    .map((log) => {
      const runType = runTypeLabels[log.run_type] || log.run_type;
      return `[${new Date(log.created_at).toLocaleString("ru-RU")}] [${log.level}] [${runType}] ${log.message}`;
    })
    .join("\n");
}

function setBanner(message, isError = false) {
  statusBanner.textContent = message;
  statusBanner.style.color = isError ? "#a13a2d" : "#2e241a";
}

function createTargetsEditor(script, localizedScript) {
  const wrapper = document.createElement("div");
  wrapper.className = "targets-editor";

  const label = document.createElement("label");
  label.className = "field-label";
  label.textContent = "Сайты для мониторинга";

  const textarea = document.createElement("textarea");
  textarea.className = "targets-input";
  textarea.rows = 4;
  textarea.value = (script.monitor_targets || []).join("\n");

  const actions = document.createElement("div");
  actions.className = "targets-actions";

  const saveButton = document.createElement("button");
  saveButton.className = "ghost-button";
  saveButton.textContent = "Сохранить сайты";

  const resetButton = document.createElement("button");
  resetButton.className = "ghost-button";
  resetButton.textContent = "Сбросить";

  saveButton.addEventListener("click", async () => {
    saveButton.disabled = true;
    try {
      const targets = textarea.value
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean);

      await api(`/api/scripts/${script.id}/targets`, {
        method: "PATCH",
        body: JSON.stringify({ targets }),
      });

      setBanner(`Сайты обновлены для "${localizedScript.name || script.name}"`);
      await loadScripts();
    } catch (error) {
      setBanner(`Не удалось обновить сайты: ${error.message}`, true);
    } finally {
      saveButton.disabled = false;
    }
  });

  resetButton.addEventListener("click", () => {
    textarea.value = getDefaultTargets(script.filename).join("\n");
  });

  actions.appendChild(saveButton);
  actions.appendChild(resetButton);
  wrapper.appendChild(label);
  wrapper.appendChild(textarea);
  wrapper.appendChild(actions);
  return wrapper;
}

async function fetchLogs(scriptId, limit) {
  return api(`/api/scripts/${scriptId}/logs?limit=${limit}`);
}

async function loadScriptLogs(scriptId, output, limit = 20) {
  output.textContent = "Загрузка логов...";
  try {
    const logs = await fetchLogs(scriptId, limit);
    output.textContent = formatLogs(logs);
  } catch (error) {
    output.textContent = `Не удалось загрузить логи: ${error.message}`;
  }
}

async function openLogsDialog(script, limit = 200) {
  const localizedScript = getLocalizedScript(script);
  activeDialogScript = script;
  dialogTitle.textContent = localizedScript.name || script.name;
  dialogFilename.textContent = script.filename;
  dialogLogsOutput.textContent = "Загрузка больших логов...";

  if (!logsDialog.open) {
    logsDialog.showModal();
  }

  try {
    const logs = await fetchLogs(script.id, limit);
    dialogLogsOutput.textContent = formatLogs(logs);
  } catch (error) {
    dialogLogsOutput.textContent = `Не удалось загрузить большие логи: ${error.message}`;
  }
}

function ensureTargetsEditor(card, script, localizedScript) {
  let editor = card.querySelector(".targets-editor");
  const supportsTargets = script.filename === "availability_monitor.py" || script.filename === "ssl_expiry_check.py";

  if (!supportsTargets) {
    if (editor) {
      editor.remove();
    }
    return;
  }

  if (!editor) {
    const description = card.querySelector(".description");
    editor = createTargetsEditor(script, localizedScript);
    description?.insertAdjacentElement("afterend", editor);
  }

  const textarea = editor.querySelector(".targets-input");
  if (textarea && document.activeElement !== textarea) {
    textarea.value = (script.monitor_targets || []).join("\n");
  }
}

function updateCardContent(card, script) {
  const localizedScript = getLocalizedScript(script);
  const title = card.querySelector(".title");
  const filename = card.querySelector(".filename");
  const description = card.querySelector(".description");
  const badge = card.querySelector(".badge");
  const lastRun = card.querySelector(".last-run");
  const exitCode = card.querySelector(".exit-code");
  const cronInput = card.querySelector(".cron-input");
  const toggleButton = card.querySelector(".toggle-script");
  const logsOutput = card.querySelector(".logs-output");

  title.textContent = localizedScript.name || script.name;
  filename.textContent = script.filename;
  description.textContent = localizedScript.description || script.description;
  if (document.activeElement !== cronInput) {
    cronInput.value = script.cron;
  }

  const badgeState = script.is_paused ? "paused" : script.last_status || "active";
  badge.className = "badge";
  badge.classList.add(badgeState);
  badge.textContent = statusLabels[badgeState] || badgeState;

  lastRun.textContent = `Последний запуск: ${formatDate(script.last_run_at)}`;
  exitCode.textContent = `Код завершения: ${script.last_exit_code ?? "н/д"}`;
  toggleButton.textContent = script.is_paused ? "Возобновить" : "Пауза";
  logsOutput.textContent = formatLogs(script.recent_logs || []);

  ensureTargetsEditor(card, script, localizedScript);
}

function buildCard(script) {
  const fragment = template.content.cloneNode(true);
  const card = fragment.querySelector(".card");
  const title = fragment.querySelector(".title");
  const filename = fragment.querySelector(".filename");
  const description = fragment.querySelector(".description");
  const badge = fragment.querySelector(".badge");
  const lastRun = fragment.querySelector(".last-run");
  const exitCode = fragment.querySelector(".exit-code");
  const cronInput = fragment.querySelector(".cron-input");
  const saveCronButton = fragment.querySelector(".save-cron");
  const runButton = fragment.querySelector(".run-script");
  const toggleButton = fragment.querySelector(".toggle-script");
  const logsOutput = fragment.querySelector(".logs-output");
  const reloadLogsButton = document.createElement("button");
  const logsHead = fragment.querySelector(".logs-head");
  const localizedScript = getLocalizedScript(script);

  card.dataset.scriptId = String(script.id);
  title.textContent = localizedScript.name || script.name;
  filename.textContent = script.filename;
  description.textContent = localizedScript.description || script.description;
  cronInput.value = script.cron;

  if (script.filename === "availability_monitor.py" || script.filename === "ssl_expiry_check.py") {
    description.insertAdjacentElement("afterend", createTargetsEditor(script, localizedScript));
  }

  const badgeState = script.is_paused ? "paused" : script.last_status || "active";
  badge.textContent = statusLabels[badgeState] || badgeState;
  badge.classList.add(badgeState);

  lastRun.textContent = `Последний запуск: ${formatDate(script.last_run_at)}`;
  exitCode.textContent = `Код завершения: ${script.last_exit_code ?? "н/д"}`;
  toggleButton.textContent = script.is_paused ? "Возобновить" : "Пауза";
  logsOutput.textContent = formatLogs(script.recent_logs || []);

  saveCronButton.addEventListener("click", async () => {
    saveCronButton.disabled = true;
    try {
      await api(`/api/scripts/${script.id}/cron`, {
        method: "PATCH",
        body: JSON.stringify({ cron: cronInput.value.trim() }),
      });
      setBanner(`Cron обновлен для "${localizedScript.name || script.name}"`);
      await loadScripts();
    } catch (error) {
      setBanner(`Не удалось обновить cron: ${error.message}`, true);
    } finally {
      saveCronButton.disabled = false;
    }
  });

  runButton.addEventListener("click", async () => {
    runButton.disabled = true;
    try {
      await api(`/api/scripts/${script.id}/run`, {
        method: "POST",
      });
      setBanner(`Скрипт "${localizedScript.name || script.name}" запущен вручную`);
      setTimeout(() => loadScripts({ silent: true }), 1200);
    } catch (error) {
      setBanner(`Не удалось запустить скрипт: ${error.message}`, true);
    } finally {
      runButton.disabled = false;
    }
  });

  toggleButton.addEventListener("click", async () => {
    toggleButton.disabled = true;
    try {
      await api(`/api/scripts/${script.id}/toggle`, {
        method: "POST",
        body: JSON.stringify({ is_paused: !script.is_paused }),
      });
      const actionText = script.is_paused ? "Скрипт возобновлен" : "Скрипт поставлен на паузу";
      setBanner(`${actionText}: "${localizedScript.name || script.name}"`);
      await loadScripts({ silent: true });
    } catch (error) {
      setBanner(`Не удалось изменить состояние: ${error.message}`, true);
    } finally {
      toggleButton.disabled = false;
    }
  });

  reloadLogsButton.className = "text-button";
  reloadLogsButton.textContent = "Обновить логи";
  reloadLogsButton.addEventListener("click", async () => {
    await loadScriptLogs(script.id, logsOutput, 20);
  });

  const buttons = document.createElement("div");
  buttons.className = "logs-buttons";

  const viewButton = document.createElement("button");
  viewButton.className = "view-more-logs text-button";
  viewButton.textContent = "Показать больше";
  viewButton.addEventListener("click", async () => {
    await openLogsDialog(script, 200);
  });

  buttons.appendChild(viewButton);
  buttons.appendChild(reloadLogsButton);
  logsHead.appendChild(buttons);

  return card;
}

function reconcileCards(scripts) {
  const ids = new Set(scripts.map((script) => script.id));

  for (const [scriptId, card] of scriptCards.entries()) {
    if (!ids.has(scriptId)) {
      card.remove();
      scriptCards.delete(scriptId);
    }
  }

  scripts.forEach((script) => {
    const existingCard = scriptCards.get(script.id);
    if (existingCard) {
      updateCardContent(existingCard, script);
      return;
    }

    const newCard = buildCard(script);
    scriptsGrid.appendChild(newCard);
    scriptCards.set(script.id, newCard);
  });
}

async function loadScripts({ silent = false } = {}) {
  if (!silent) {
    setBanner("Загрузка списка скриптов...");
  }

  try {
    const scripts = await api("/api/scripts");
    if (!scripts.length) {
      scriptsGrid.innerHTML = "";
      scriptCards.clear();
      setBanner("Скрипты не найдены", true);
      return;
    }

    reconcileCards(scripts);
    if (!silent) {
      setBanner(`Загружено скриптов: ${scripts.length}. Frontend доступен на :18180, backend API на :18000`);
    }
  } catch (error) {
    setBanner(`Не удалось загрузить список скриптов: ${error.message}`, true);
  }
}

closeDialogButton.addEventListener("click", () => {
  logsDialog.close();
});

logsDialog.addEventListener("click", (event) => {
  if (event.target === logsDialog) {
    logsDialog.close();
  }
});

dialogLoad50.addEventListener("click", async () => {
  if (activeDialogScript) {
    await openLogsDialog(activeDialogScript, 50);
  }
});

dialogLoad200.addEventListener("click", async () => {
  if (activeDialogScript) {
    await openLogsDialog(activeDialogScript, 200);
  }
});

dialogLoad500.addEventListener("click", async () => {
  if (activeDialogScript) {
    await openLogsDialog(activeDialogScript, 500);
  }
});

refreshButton.addEventListener("click", () => loadScripts());

loadScripts();
setInterval(() => {
  loadScripts({ silent: true });
}, 15000);


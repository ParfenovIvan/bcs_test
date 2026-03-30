const apiBaseUrl = `${window.location.protocol}//${window.location.hostname}:8000`;

const statusBanner = document.getElementById("statusBanner");
const scriptsGrid = document.getElementById("scriptsGrid");
const refreshButton = document.getElementById("refreshButton");
const template = document.getElementById("scriptCardTemplate");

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
    description: "При каждом запуске проверяет три домена и записывает HTTP-статусы в лог.",
  },
  "system_snapshot.py": {
    name: "Снимок системы",
    description: "Собирает метрики CPU, оперативной памяти и диска на сервере.",
  },
  "file_heartbeat.py": {
    name: "Файловый heartbeat",
    description: "Подсчитывает Python-файлы в контейнере и пишет служебную heartbeat-запись.",
  },
};

const runTypeLabels = {
  manual: "вручную",
  scheduled: "по расписанию",
};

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

async function loadScriptLogs(scriptId, output) {
  output.textContent = "Загрузка логов...";
  try {
    const logs = await api(`/api/scripts/${scriptId}/logs?limit=20`);
    output.textContent = formatLogs(logs);
  } catch (error) {
    output.textContent = `Не удалось загрузить логи: ${error.message}`;
  }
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
  const reloadLogsButton = fragment.querySelector(".reload-logs");
  const localizedScript = scriptTranslations[script.filename] || {};

  title.textContent = localizedScript.name || script.name;
  filename.textContent = script.filename;
  description.textContent = localizedScript.description || script.description;
  cronInput.value = script.cron;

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
      setBanner(`Cron обновлен для "${script.name}"`);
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
      setBanner(`Скрипт "${script.name}" запущен вручную`);
      setTimeout(loadScripts, 1200);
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
      setBanner(`${script.is_paused ? "Скрипт возобновлен" : "Скрипт поставлен на паузу"}: "${script.name}"`);
      await loadScripts();
    } catch (error) {
      setBanner(`Не удалось изменить состояние: ${error.message}`, true);
    } finally {
      toggleButton.disabled = false;
    }
  });

  reloadLogsButton.addEventListener("click", async () => {
    await loadScriptLogs(script.id, logsOutput);
  });

  return card;
}

async function loadScripts() {
  setBanner("Загрузка списка скриптов...");
  scriptsGrid.innerHTML = "";

  try {
    const scripts = await api("/api/scripts");
    if (!scripts.length) {
      setBanner("Скрипты не найдены", true);
      return;
    }

    scripts.forEach((script) => {
      scriptsGrid.appendChild(buildCard(script));
    });
    setBanner(`Загружено скриптов: ${scripts.length}. Frontend доступен на :8080, backend API на :8000`);
  } catch (error) {
    setBanner(`Не удалось загрузить список скриптов: ${error.message}`, true);
  }
}

refreshButton.addEventListener("click", loadScripts);

loadScripts();
setInterval(loadScripts, 15000);

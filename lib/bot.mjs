const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function startBot({ token, webAppUrl, log = console } = {}) {
  if (!token) return null;
  const base = `https://api.telegram.org/bot${token}`;
  let stopped = false;

  async function call(method, payload = {}) {
    const response = await fetch(`${base}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) {
      throw new Error(`${method}: ${data?.description || `HTTP ${response.status}`}`);
    }
    return data.result;
  }

  async function main() {
    const me = await call("getMe");
    log.info?.(`[bot] połączono jako @${me.username}`);

    try {
      await call("setMyCommands", {
        commands: [
          { command: "start", description: "Otwórz rozkłady Wrocławia" },
        ],
      });
      if (webAppUrl && webAppUrl.startsWith("https://")) {
        await call("setChatMenuButton", {
          menu_button: {
            type: "web_app",
            text: "Jakdojadę",
            web_app: { url: webAppUrl },
          },
        });
        log.info?.("[bot] menu button ustawiony");
      } else {
        log.warn?.("[bot] brak poprawnego WEBAPP_URL (https://) — pomijam menu button");
      }
    } catch (error) {
      log.warn?.(`[bot] konfiguracja menu: ${error.message}`);
    }

    let offset = 0;
    while (!stopped) {
      try {
        const updates = await call("getUpdates", {
          offset,
          timeout: 25,
          allowed_updates: ["message"],
        });
        for (const update of updates ?? []) {
          offset = Math.max(offset, (update.update_id ?? 0) + 1);
          const message = update.message;
          if (!message?.text) continue;
          if (!message.text.startsWith("/start")) continue;
          const keyboard =
            webAppUrl && webAppUrl.startsWith("https://")
              ? {
                  inline_keyboard: [
                    [{ text: "Otwórz Jakdojadę", web_app: { url: webAppUrl } }],
                  ],
                }
              : undefined;
          await call("sendMessage", {
            chat_id: message.chat.id,
            text: "Rozkłady MPK Wrocław — tramwaje i autobusy. Otwórz aplikację i sprawdź najbliższe odjazdy.",
            ...(keyboard ? { reply_markup: keyboard } : {}),
          });
        }
      } catch (error) {
        if (stopped) break;
        log.warn?.(`[bot] ${error.message}`);
        await sleep(3000);
      }
    }
  }

  main().catch((error) => log.warn?.(`[bot] ${error.message}`));
  return {
    stop() {
      stopped = true;
    },
  };
}

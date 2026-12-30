import { ZCODE_APP_NAME, type Locale } from "@zcode/shared";
import zhCN from "./locales/zh-CN.js";
import enUS from "./locales/en-US.js";
import jaJP from "./locales/ja-JP.js";
import ruRU from "./locales/ru-RU.js";
import koKR from "./locales/ko-KR.js";
import esES from "./locales/es-ES.js";
import ptBR from "./locales/pt-BR.js";
import idID from "./locales/id-ID.js";
import hiIN from "./locales/hi-IN.js";
import trTR from "./locales/tr-TR.js";

/**
 * 语言 → 翻译消息映射。IntlProvider 与 ErrorBoundary 共用这一份。
 * 中英以外的文案表可能缺 key（例如官方版本安全校验文案只有中英），缺失时先回退 en-US，
 * 避免界面直接露出 key；中文表是完整的，不需要合并。
 */
// 只处理应用内置的翻译模板，不能在格式化后替换用户的文件名、项目名或聊天内容。
function appMessages(messages: Record<string, string>): Record<string, string> {
  if (ZCODE_APP_NAME === "YZCode") return messages;
  const branded = { ...messages };
  for (const key in branded) {
    const text = branded[key];
    if (text?.includes("YZCode")) branded[key] = text.replaceAll("YZCode", () => ZCODE_APP_NAME);
  }
  return branded;
}

export const LOCALE_MESSAGES: Record<Locale, Record<string, string>> = {
  "zh-CN": appMessages(zhCN),
  "en-US": appMessages(enUS),
  "ja-JP": appMessages({ ...enUS, ...jaJP }),
  "ko-KR": appMessages({ ...enUS, ...koKR }),
  "es-ES": appMessages({ ...enUS, ...esES }),
  "pt-BR": appMessages({ ...enUS, ...ptBR }),
  "ru-RU": appMessages({ ...enUS, ...ruRU }),
  "id-ID": appMessages({ ...enUS, ...idID }),
  "hi-IN": appMessages({ ...enUS, ...hiIN }),
  "tr-TR": appMessages({ ...enUS, ...trTR }),
};

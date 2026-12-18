import { resolveLanguage, textDirection } from "@shared/i18n/languages";
import { speakLanguage } from "@shared/i18n/load";
import { TRANSLATIONS } from "@shared/i18n/messages.generated";
import "./logPage.css";
import { startLogPage } from "./page";

// The log page speaks the browser's own language when the catalog has it, English otherwise.
const tag = resolveLanguage(navigator.languages, ["en", ...Object.keys(TRANSLATIONS)]);
void speakLanguage(tag).then(() => {
  document.documentElement.lang = tag;
  document.documentElement.dir = textDirection(tag);
  startLogPage({
    doc: document,
    storage: localStorage,
    fetch: (...args) => fetch(...args),
    history,
    location,
  });
});

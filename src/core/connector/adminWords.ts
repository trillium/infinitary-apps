import { adminsOffWords } from "./grants";

/** Who lets a program do more, said where a refusal or a description names what it lacks. */
export const whoAllows = (admins: boolean) =>
  // i18n-exempt: answered to the connected program in English
  `only the captain${admins ? ", or a program the captain made an admin," : ""} can allow it`;

/** Why a connect card's buttons are held back from every program, said beside what else is. */
export const connectCardsHeld = () =>
  // i18n-exempt: answered to the connected program in English
  `${adminsOffWords()}, so no program presses a connect card's Allow or Not now, whatever consent it holds, until the captain turns that on.`;

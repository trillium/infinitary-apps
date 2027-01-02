/**
 * What a failed save of one of the fork's on/off switches says, spread into
 * `REQUEST_COPY`: the fallback when the home gave no reason, and the words
 * before the reason it gave.
 */
export const FORK_REQUEST_COPY = {
  // i18n-exempt: fork-only words stay English (docs/i18n.md, "Translating")
  "inf:settings:unattended-page-press:set": {
    fallback: "Could not save the setting for asking your approving devices. Please try again.",
    prefix: "Could not save the setting for asking your approving devices: ",
  },
  // i18n-exempt: fork-only words stay English (docs/i18n.md, "Translating")
  "inf:settings:saved-token-first:set": {
    fallback: "Could not save the saved setup token setting. Please try again.",
    prefix: "Could not save the saved setup token setting: ",
  },
  // i18n-exempt: fork-only words stay English (docs/i18n.md, "Translating")
  "inf:settings:update-keeps-crew:set": {
    fallback:
      "Could not save the setting for updating without stopping the crew. Please try again.",
    prefix: "Could not save the setting for updating without stopping the crew: ",
  },
} as const;

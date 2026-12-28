/**
 * Whether a computer makes accounts of the setup-token files in its folder
 * (docs/claude-client.md, "A folder of setup tokens"), which the sign-in card
 * needs before it offers Use a setup token. The home knows by its own start.
 * Another computer says so with its sign-ins (`canAddToken`); a Mac counts
 * without saying it, since Macs read the folder before that word existed.
 */
export function readsTokenFiles(
  computer: string | null,
  facts: {
    home: boolean;
    says: (deviceId: string) => boolean;
    isMac: (deviceId: string) => boolean;
  },
): boolean {
  if (computer === null) return facts.home;
  return facts.says(computer) || facts.isMac(computer);
}

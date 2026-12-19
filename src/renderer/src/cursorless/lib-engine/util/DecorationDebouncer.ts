import type { Configuration } from "../../lib-common/index";
import { Debouncer } from "../../lib-common/index";

export class DecorationDebouncer {
  private debouncer: Debouncer;

  constructor(configuration: Configuration, callback: () => void) {
    this.debouncer = new Debouncer(
      callback,
      configuration.getOwnConfiguration("decorationDebounceDelayMs"),
    );
    this.run = this.run.bind(this);
  }

  run() {
    this.debouncer.run();
  }

  dispose() {
    this.debouncer.dispose();
  }
}

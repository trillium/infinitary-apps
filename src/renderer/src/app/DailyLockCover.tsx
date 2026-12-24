import * as m from "@shared/i18n/messages.generated";
import { workingCountsOf } from "@shared/nowPanel";
import type { TaskBoard } from "@shared/tasks";
import { useEffect, useRef, useState } from "react";
import { Button } from "../design";
import { thisDesktop } from "../design/core/desktop";
import { isTouchOnly } from "../design/core/device";
import { focusWithRing } from "../design/focus";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { followDailyLockFailures } from "./dailyLockKeys";
import { confirmDailyLock } from "./dailyLockState";
import { WindowControls } from "./TopBar";
import "./dailyLock.css";

/** How many tasks are working now, as the Tasks panel counts them; null until the board is read. */
function useRunningTasks(): number | null {
  const [running, setRunning] = useState<number | null>(null);
  useEffect(
    () =>
      appReadExecutor().subscribe(
        "tasks.board",
        { closed: false },
        {
          onValue: (value) => setRunning(workingCountsOf((value as TaskBoard).tasks).working),
          onError: () => setRunning(null),
        },
      ),
    [],
  );
  return running;
}

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The daily lock's words and its one button, over the crew animation (docs/daily-lock.md). */
export function DailyLockCover() {
  const button = useRef<HTMLButtonElement>(null);
  const running = useRunningTasks();
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => followDailyLockFailures((error) => setFailure(wordsOf(error))), []);
  // Again when the window comes back to the front, so Return always has the button.
  useEffect(() => {
    const focus = () => {
      if (button.current) focusWithRing(button.current);
    };
    focus();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);
  return (
    <div className="fm-daily-lock" data-daily-lock="" role="dialog" aria-modal="true">
      <div className="fm-daily-lock-drag" />
      {thisDesktop().windowControls === "app" && <WindowControls />}
      <div className="fm-daily-lock-words">
        <h1>{m.dailyLockTitle()}</h1>
        <p>{m.dailyLockBody()}</p>
        <Button
          ref={button}
          variant="primary"
          onClick={() => {
            setFailure(null);
            void confirmDailyLock().catch((error: unknown) => setFailure(wordsOf(error)));
          }}
        >
          {m.dailyLockConfirm()}
        </Button>
        {/* No key hint where there is no keyboard (docs/web-view.md). */}
        {!isTouchOnly() && <p className="fm-daily-lock-note">{m.dailyLockHint()}</p>}
        {running !== null && (
          <p className="fm-daily-lock-note">{m.dailyLockCrew({ count: running })}</p>
        )}
        {failure && (
          <p className="fm-daily-lock-failure" role="alert">
            {failure}
          </p>
        )}
      </div>
    </div>
  );
}

import * as actions from "@shared/actions";
import * as cardAnswers from "@shared/cardAnswers";
import * as cardButtonWords from "@shared/cardButtonWords";
import * as cardOverlay from "@shared/cardOverlay";
import * as cardPictures from "@shared/cardPictures";
import * as cardQuestions from "@shared/cardQuestions";
import * as cardSearch from "@shared/cardSearch";
import * as cards from "@shared/cards";
import * as taskChannels from "@shared/channels/tasks";
import * as connectorShapes from "@shared/connector";
import * as connectorWords from "@shared/connectorWords";
import * as deviceNames from "@shared/deviceNames";
import * as devices from "@shared/devices";
import * as accountSetup from "@shared/fork_accountSetup";
import * as screenMoves from "@shared/fork_screenMoves";
import * as screenStep from "@shared/fork_screenStep";
import * as voiceService from "@shared/fork_voiceService";
import * as language from "@shared/i18n/current";
import * as format from "@shared/i18n/format";
import * as messages from "@shared/i18n/messages.generated";
import * as said from "@shared/i18n/said";
import * as keymap from "@shared/keymap";
import * as lastTurn from "@shared/lastTurn";
import * as liveVoice from "@shared/liveVoice";
import * as modelSlots from "@shared/modelSlots";
import * as placement from "@shared/placement";
import * as preferences from "@shared/preferences";
import * as screens from "@shared/screens";
import * as searchText from "@shared/searchText";
import * as settingValues from "@shared/settingValues";
import * as taskTitle from "@shared/taskTitle";
import * as textCut from "@shared/textCut";
import * as through from "@shared/through";
import * as usageNow from "@shared/usageNow";
import * as windowRun from "@shared/windowRun";
import * as wordsAuthority from "@shared/wordsAuthority";
import * as zod from "zod";
import * as keyFile from "../accounts/fork_keyFile";
import * as asked from "../askedFromTheCommand";
import * as attachments from "../attachments";
import * as cardWords from "../axi/cardWords";
import * as appTools from "../pi/appTools";
import * as cardGate from "./cardGate";
import * as picturedAnswer from "./fork_picturedAnswer";
import * as resources from "./fork_resources";
import * as toolContent from "./fork_toolContent";
import * as grants from "./grants";
import * as store from "./store";
import * as toolRefusals from "./toolRefusals";

/**
 * Fork: the modules a rebuilt tool layer takes from the running app instead
 * of carrying its own copy (docs/connector.md, "Reloading the tools"). Each
 * key is the module's path in the repository, or a package's name.
 *
 * A module belongs here when a second copy would not be the same thing: it
 * holds something of the running app (who is asking now, the language, zod's
 * registry), or the app tells its values by their class (a refusal, a
 * pictured answer, a card's media). The resources are here because the
 * connector lists them itself. The consent gate (`grants.ts`, `cardGate.ts`)
 * is here so no reload can replace it. Every other module the tools import
 * from outside their own files is here too, so the build's own tools rebuild
 * with no copy at all; `tests/fork_tool-layer-build.test.ts` holds that.
 *
 * A name added here reaches a layer only after the app restarts into the
 * build that shares it.
 */
export const TOOL_LAYER_SHARES: Readonly<Record<string, object>> = {
  zod,
  "src/core/accounts/fork_keyFile.ts": keyFile,
  "src/core/askedFromTheCommand.ts": asked,
  "src/core/attachments.ts": attachments,
  "src/core/axi/cardWords.ts": cardWords,
  "src/core/connector/cardGate.ts": cardGate,
  "src/core/connector/fork_picturedAnswer.ts": picturedAnswer,
  "src/core/connector/fork_resources.ts": resources,
  "src/core/connector/fork_toolContent.ts": toolContent,
  "src/core/connector/grants.ts": grants,
  "src/core/connector/store.ts": store,
  "src/core/connector/toolRefusals.ts": toolRefusals,
  "src/core/pi/appTools.ts": appTools,
  "src/shared/actions.ts": actions,
  "src/shared/cardAnswers.ts": cardAnswers,
  "src/shared/cardButtonWords.ts": cardButtonWords,
  "src/shared/cardOverlay.ts": cardOverlay,
  "src/shared/cardPictures.ts": cardPictures,
  "src/shared/cardQuestions.ts": cardQuestions,
  "src/shared/cardSearch.ts": cardSearch,
  "src/shared/cards.ts": cards,
  "src/shared/channels/tasks.ts": taskChannels,
  "src/shared/connector.ts": connectorShapes,
  "src/shared/connectorWords.ts": connectorWords,
  "src/shared/deviceNames.ts": deviceNames,
  "src/shared/devices.ts": devices,
  "src/shared/fork_accountSetup.ts": accountSetup,
  "src/shared/fork_screenMoves.ts": screenMoves,
  "src/shared/fork_screenStep.ts": screenStep,
  "src/shared/fork_voiceService.ts": voiceService,
  "src/shared/i18n/current.ts": language,
  "src/shared/i18n/format.ts": format,
  "src/shared/i18n/messages.generated.ts": messages,
  "src/shared/i18n/said.ts": said,
  "src/shared/keymap.ts": keymap,
  "src/shared/lastTurn.ts": lastTurn,
  "src/shared/liveVoice.ts": liveVoice,
  "src/shared/modelSlots.ts": modelSlots,
  "src/shared/placement.ts": placement,
  "src/shared/preferences.ts": preferences,
  "src/shared/screens.ts": screens,
  "src/shared/searchText.ts": searchText,
  "src/shared/settingValues.ts": settingValues,
  "src/shared/taskTitle.ts": taskTitle,
  "src/shared/textCut.ts": textCut,
  "src/shared/through.ts": through,
  "src/shared/usageNow.ts": usageNow,
  "src/shared/windowRun.ts": windowRun,
  "src/shared/wordsAuthority.ts": wordsAuthority,
};

import type { Modifier } from "../../lib-common/index";
import type { ComplexModifier } from "./modifiers/modifier.types";
import type { ModifierStage } from "./PipelineStages.types";

export interface ModifierStageFactory {
  create(modifier: Modifier | ComplexModifier): ModifierStage;
}

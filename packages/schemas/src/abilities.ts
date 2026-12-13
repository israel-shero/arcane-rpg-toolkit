/** D92–94/D103 versioned reference contracts. Property-specific models remain provisional. */
import {z} from "zod";
import {provenanceSchema} from "./provenance.js";
const id=z.string().regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/);
const revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const positive=z.number().finite().positive();
const nonnegative=z.number().finite().nonnegative();
const ref=z.object({id,revision}).strict();
const positiveTicks=positive.int().max(Number.MAX_SAFE_INTEGER);
export const abilityDefinitionSchema=z.object({
 schemaVersion:z.literal(1),rulesBaseline:z.literal("D107"),id,revision,
 referenceDurationTicks:positiveTicks,referenceDamage:positive,referenceMana:positive,rangeMetres:positive,
 origin:z.string().min(1),mechanism:z.string().min(1),
 provenance:provenanceSchema
}).strict();
const propertyModel=z.object({
 base:positive,rankGain:nonnegative,
 dependencies:z.array(z.object({attributeId:id,weight:positive}).strict()),
 provenance:provenanceSchema
}).strict();
export const abilityCalibrationSchema=z.object({
 schemaVersion:z.literal(1),id,revision,ability:ref,catalog:ref,
 speed:propertyModel,maxPower:propertyModel,efficiency:propertyModel,
 belowDesignPenalty:positive.max(.5),aboveDesignPenalty:positive,
 operatingPointPolicy:z.literal("D93-reference-off-design"),
 envelopePolicy:z.literal("permanent-and-effective-reference"),
 provenance:provenanceSchema
}).strict();
export const abilityDevelopmentSchema=z.object({
 schemaVersion:z.literal(1),id,revision,character:ref,ability:ref,calibration:ref,
 acquisitionAuthorizationId:z.string().min(1),rankAuthorizationId:z.string().min(1),
 ranks:z.object({speed:nonnegative,maxPower:nonnegative,efficiency:nonnegative}).strict(),
 actualXpSpent:nonnegative.int().max(Number.MAX_SAFE_INTEGER)
}).strict();
export const preparedAbilitySchema=z.object({
 schemaVersion:z.literal(1),id,revision,character:ref,ability:ref,development:ref,calibration:ref,
 optimalPower:positive,optimalMana:positive,
 designAuthorizationId:z.string().min(1),capacityAuthorizationId:z.string().min(1)
}).strict();
export type AbilityDefinition=z.infer<typeof abilityDefinitionSchema>;
export type AbilityCalibration=z.infer<typeof abilityCalibrationSchema>;
export type AbilityDevelopment=z.infer<typeof abilityDevelopmentSchema>;
export type PreparedAbility=z.infer<typeof preparedAbilitySchema>;

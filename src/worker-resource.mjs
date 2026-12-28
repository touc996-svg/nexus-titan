// Applies V8 heap/stack limits in the actual research worker. External ArrayBuffers,
// native memory and total process RSS are outside these limits.
export const researchWorkerLimits=Object.freeze({maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16,stackSizeMb:4})

export type NeuralForgePreferences = {
  defaultDataset: "xor" | "circles" | "spiral" | "regression";
  defaultActivation: "relu" | "tanh" | "sigmoid" | "leaky_relu";
  defaultOptimizer: "adam" | "sgd";
  defaultEpochs: number;
  defaultLearningRate: string;
  defaultHiddenLayers: string;
  editorFontSize: number;
  editorWordWrap: boolean;
  autosave: boolean;
};
export const DEFAULT_PREFERENCES: NeuralForgePreferences = {
  defaultDataset: "xor", defaultActivation: "relu", defaultOptimizer: "adam",
  defaultEpochs: 40, defaultLearningRate: "0.01", defaultHiddenLayers: "16, 16",
  editorFontSize: 13, editorWordWrap: true, autosave: true,
};
export const PREFERENCES_KEY = "neuralforge.preferences.v1";
export function getPreferences(): NeuralForgePreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || "{}");
    return { ...DEFAULT_PREFERENCES, ...saved };
  } catch { return DEFAULT_PREFERENCES; }
}

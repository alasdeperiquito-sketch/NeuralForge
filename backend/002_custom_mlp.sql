-- Allow custom dense neural networks in the NeuralForge model registry.
alter table public.neuralforge_models
  drop constraint if exists neuralforge_models_model_type_check;

alter table public.neuralforge_models
  add constraint neuralforge_models_model_type_check
  check (model_type in ('mlp-circles', 'mlp-custom'));

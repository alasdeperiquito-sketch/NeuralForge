# NeuralForge Local Engine (preview)

Motor local de entrenamiento PyTorch. No llama a NeuralForge Cloud, no necesita conexión a Internet una vez instaladas sus dependencias y no ejecuta código Python enviado por datasets o por la web.

## Requisitos

- Windows 10/11 de 64 bits.
- Python 3.10 o 3.11.
- CPU; si PyTorch detecta una GPU CUDA compatible, la utilizará automáticamente.

## Instalación inicial (requiere Internet una sola vez)

Abre PowerShell en esta carpeta:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Después de instalar, el entrenamiento no necesita Internet.

## Entrenar

```powershell
python train.py --config config.example.json
```

Los modelos y métricas se guardan en `neuralforge-local\`. Se crea un checkpoint al terminar cada época.

## Reanudar

Si el proceso se interrumpe, ejecuta:

```powershell
python train.py --config config.example.json --resume
```

El motor restaura pesos, estado del optimizador y época desde el checkpoint.

## Estado de esta versión

- Disponible: entrenamiento MLP de datasets sintéticos XOR, círculos, espiral y regresión.
- Disponible: CPU/GPU CUDA detectada por PyTorch, checkpoints locales y reanudación.
- Próximo: importación CSV local, conexión con la interfaz de Training Manager y empaquetado como aplicación de Windows.
- Todavía no incluye Transformers ni modelos de difusión; el motor está organizado como una primera base para añadir entrenadores especializados.

No abras puertos ni publiques el motor local en Internet. En esta versión funciona como herramienta local de línea de comandos.

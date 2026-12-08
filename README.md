# MagSpin

A Conrad Challenge project website with the team's story, people, rotor head model and brand identity. Website source files are in `docs/`.

**[View the website](https://magspin-mrk4.zai-ai.site/)** · **[GitHub Pages](https://lst20101025-droid.github.io/Cornad_Magspin/)**

## Local preview

Open `docs/index.html` directly for an offline preview, or run:

```text
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Then open http://127.0.0.1:8000/.

## Website content

- **Story:** The supplied English story and introductions for Brookey Wu, Henry Liu, Lucas Liang and Cindy Hu.
- **Model:** The team's real CAD rotor head, embedded directly in the homepage. Drag to rotate, use the slider or assembly buttons to explore its parts, and use the camera buttons or keyboard to zoom. Page scrolling remains independent of the model.
- **Brand:** The MagSpin name and supplied logo. Colors and voice fields remain empty until approved by the team.

All website text and controls are in English. Fonts, model data, fallback renders and dependencies are stored locally; sources and licences are in `docs/licenses/`. The original CAD and simulation packages are not included.

## Deployment

GitHub Pages publishes the `main` branch's `/docs` directory automatically. ZCode Sites is deployed separately from the same website source; updating GitHub does not update the ZCode site.

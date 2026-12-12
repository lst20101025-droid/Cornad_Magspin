# MagSpin

A Conrad Challenge project website with the team's rotor head model, synchronized simulation charts, story and people. Website source files are in `docs/`.

**[GitHub Pages](https://axiom-lucas.github.io/Cornad_Magspin/)** · **[Alternative website](https://magspin-mrk4.zai-ai.site/)**

The alternative website is deployed separately and may show an earlier version.

## Local preview

Open `docs/index.html` directly for an offline preview, or run:

```text
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Then open http://127.0.0.1:8000/.

## Website content

- **Model:** The team's real CAD rotor head appears directly below the hero. It stays fully assembled, with rotation, zoom and reset controls. The first successful, visible load starts wind once at +50% to the right; leaving the viewer, hiding the page, reduced-motion preferences or a WebGL failure stop operation without automatically restarting. Signed wind controls world-space airflow and simplified Magnus-force, torque and inertia dynamics. Cylinder witness marks make self-spin visible.
- **Synchronized charts:** Fixed and random wind groups each contain a net-energy comparison and three motor-torque charts. One Time slider beneath the random-wind group updates all eight charts immediately. Complete original CSV samples are embedded in the page, so interaction does not wait for video downloads, seeking or a separate data request. The simulation runs from 0 to 100 seconds in 0.05-second samples, as documented by the source `time_s` column. Initial nonzero motor torques and all 2,001 samples per scenario are preserved. Simulation outputs are not measured performance or validation of the live 3D model.
- **Story:** The supplied English story and introductions for Brookey Wu, Henry Liu, Lucas Liang and Cindy Hu remain unchanged.
- **Brand:** The supplied MagSpin logo sits to the left of the Story title, without extra brand-name text or field labels.

All website text and controls are in English. Fonts, model data, chart frame sources, fallback images and dependencies are stored locally; sources and licences are in `docs/licenses/`. Original CAD, simulation scripts and internal working packages are not included.

## Checks

Run the dynamics, model-controller and synchronized-chart regression tests with:

```text
node --test tests/dynamics.test.cjs tests/model-viewer.test.cjs tests/simulation-timeline.test.cjs
```

The live 3D model uses assumed differential cylinder control. It omits wake interactions, cylinder-drive energy and motor reaction torque, and is not validated against measurements. It cannot establish measured performance or net electrical output.

## Deployment

GitHub Pages publishes the `main` branch's `/docs` directory automatically. ZCode Sites is deployed separately; updating GitHub does not update the alternative site.

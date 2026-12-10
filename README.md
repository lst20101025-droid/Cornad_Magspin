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
- **Model:** The team's real CAD rotor head, embedded directly in the homepage. Wind On/Off and a signed relative wind control drive world-space 3D airflow and simplified Magnus-force, torque and inertia dynamics. Reversing wind brakes the rotor before it can reverse. Individual cylinder witness marks make self-spin visible. Disassembly stops operation until fully reassembled; camera and page scrolling remain independent. The model assumes differential cylinder control and is not validated against measurements or suitable for net-power claims. Time-series controls await measured data.
- **Brand:** Only the supplied MagSpin logo is shown, without a duplicate name or field labels. Colors and design content are not displayed.

All website text and controls are in English. Fonts, model data, fallback renders and dependencies are stored locally; sources and licences are in `docs/licenses/`. The original CAD and simulation packages are not included.

## Dynamics checks

The standalone normalized dynamics module is `docs/assets/js/dynamics.js`. Run its 14 force, reversal, inertia, frame-rate and shutdown checks with:

```text
node --test tests/dynamics.test.cjs
```

The visual model omits wake interactions, cylinder-drive energy and motor reaction torque. It cannot establish measured performance or net electrical output.

## Deployment

GitHub Pages publishes the `main` branch's `/docs` directory automatically. ZCode Sites is deployed separately from the same website source; updating GitHub does not update the ZCode site.

[![DOI](https://zenodo.org/badge/797952110.svg)](https://doi.org/10.5281/zenodo.14603935)     [![arXiv](https://img.shields.io/badge/arXiv-2412.21159-b31b1b.svg)](https://arxiv.org/abs/2412.21159)

# UNISEP — Unified Sensor Placement Framework

A unified framework for standardizing sensor placement across different sensing modalities and applications in human motion capture and wearable technology.

## Overview

This framework addresses the critical need for standardized sensor placement protocols in human movement analysis and physiological monitoring. While existing standards like SENIAM address specific applications, there has been no comprehensive framework spanning different sensing modalities and applications. Our standard ensures reproducibility and transferability of human movement data across different recording systems and research domains.

## Key Features

- **Precise Anatomical Landmarks**: Comprehensive set of anatomical landmarks chosen for reliability and accessibility
- **Standardized Coordinate Systems**: Clear definitions for 15 body segments plus the neck
- **Hierarchical Reference Frames**: Structured approach to relating different coordinate systems
- **Quantified Precision Levels**: Three-tier system for placement accuracy
- **BIDS/HED Compatible**: Designed to work with existing data sharing standards

## Documentation

- 📖 [Full Paper on arXiv](https://doi.org/10.48550/arXiv.2412.21159)
- 🌐 [Framework Website](https://unisep-framework.github.io)
- 📊 [Complete Anatomical Table](https://unisep-framework.github.io/anatomical_table.html)
- [Placement preview](placement_preview.qmd) with 3D sensor placement, landmark projections and JSON export
- 🧩 [Use cases](https://unisep-framework.github.io/use_cases.html) and [Schema & vocabularies](https://unisep-framework.github.io/schema.html)
- 📝 [Changelog](CHANGELOG.md)

## Repository structure

| Path | Content |
|---|---|
| `index.qmd`, `anatomical_table.qmd`, `use_cases.qmd`, `schema.qmd`, `authors.qmd` | Quarto website (framework description, landmark table — the normative core —, use cases, schema page, authors) |
| `placement_preview.qmd`, `placement/` | Interactive placement preview, nominal landmarks, segmented SMPL-Body skin and illustrative skeleton |
| `paper.md` | arXiv preprint (version 1, 2024) as Markdown; superseded by version 0.2.0 where they differ |
| `schema/v0.2/` | Reference schema for placement records (JSON Schema 2020-12) and controlled vocabularies |
| `examples/` | Example placement records, EMG-BIDS coordinate-system files and a minimal EMG-BIDS dataset (`bids_minimal/`) |
| `unisep/` | Python reference implementation (segment frames and normalized coordinates) |
| `scripts/` | Validation and consistency scripts, BIDS example generator |
| `tests/` | Unit tests and valid/invalid fixtures |
| `pics/` | Illustrations |
| `.github/workflows/` | `publish.yml` (website, on push to `main`), `validate.yml` (validation and tests) |

## Placement preview

Run `quarto preview` and open **Placement preview** in the navigation bar. The browser loads the meshes from the site and computes the projections locally. **Bones** toggles the approximate skeleton across all views. Placement and landmark visibility always use the skin. Each export is a single placement record with `MeasurementMethod` set to `template`. The fiducials in `placement/coordinates.js` are estimates for this specific mesh.

The mesh in `placement/body.glb` is adapted from [SMPL-Body](https://smpl.is.tue.mpg.de/bodylicense.html) by the Max Planck Institute for Intelligent Systems ([Loper et al., 2015](https://smpl.is.tue.mpg.de/)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The two [Meshcapade sample OBJs](https://github.com/Meshcapade/SMPL_texture_samples/tree/main/Textured_Mesh_samples) were averaged, reposed and segmented. To rebuild the bundled mesh, run `.venv/bin/python scripts/build_preview_mesh.py /path/to/Textured_Mesh_samples` with NumPy installed. Normal site builds use the bundled file.

The separate skeleton in `placement/bones.glb` is a [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) adaptation of [Écorché](https://github.com/Charleeh/ecorche). We extracted bones and costal cartilage, simplified and reposed them to fit the preview, and split them along the skin's segment boundaries. The geometry comes from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/) © The Database Center for Life Science ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The [upstream credits](https://github.com/Charleeh/ecorche/blob/320805e06aee51e2e6f6b22533eb2a59d43f2d4d/ATTRIBUTION.md) also cover Z-Anatomy by Gauthier Kervyn.

To rebuild the skeleton, download the [source GLB](https://raw.githubusercontent.com/Charleeh/ecorche/320805e06aee51e2e6f6b22533eb2a59d43f2d4d/model/ecorche.glb) and run `.venv/bin/python scripts/build_preview_bones.py /path/to/ecorche.glb` with NumPy and `fast-simplification==0.2.0` installed. These build dependencies are optional for the website.

## Validation

Requires Python ≥ 3.10. The preview integration tests run when Node.js 22+ is available.

```bash
python -m venv .venv && .venv/bin/pip install jsonschema pytest numpy
.venv/bin/python scripts/validate_examples.py   # examples and fixtures against the schema
.venv/bin/python -m pytest                       # unit tests (validation, reference implementation)
```

The same checks run in GitHub Actions on every push and pull request. The minimal BIDS dataset can be regenerated with `scripts/make_bids_minimal.py` (needs `pyedflib`) and checked with the [BIDS validator](https://github.com/bids-standard/bids-validator) (`pip install bids-validator-deno`, then `bids-validator-deno examples/bids_minimal`).

## How to cite

Please cite UNISEP using the metadata in [`CITATION.cff`](CITATION.cff) (GitHub: "Cite this repository").

- Zenodo concept DOI (all versions): [10.5281/zenodo.14603935](https://doi.org/10.5281/zenodo.14603935)
- Preprint: [arXiv:2412.21159](https://doi.org/10.48550/arXiv.2412.21159)

## Contributing

We welcome contributions from the research community in several key areas:

- Opinions on the preprint and the proposed framework (the preprint is available on arXiv as well as here in the repository as `paper.md`)
- Standard vocabulary and communication formats through BIDS, HED, and other specifications
- Validation studies for inter-operator reliability assessment
- Mappings between this framework and existing standards (such as SENIAM)
- Software tools for coordinate calculation and placement visualization

Please submit your suggestions and feedback via the Issues section.

## License

The project code is licensed under the [MIT License](LICENSE.md). The SMPL-Body mesh is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and the separate skeleton is [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

# Environment materials

Surface textures are derived from Poly Haven's CC0 assets:

- [Grass Ground](https://polyhaven.com/a/grass_ground), Charlotte Baglioni.
- [Rock Boulder Dry](https://polyhaven.com/a/rock_boulder_dry), Dimitrios Savva and Rico Cilliers.
- [Brown Mud Rocks 01](https://polyhaven.com/a/brown_mud_rocks_01), Rob Tuytel.
- [Rocky Terrain 02](https://polyhaven.com/a/rocky_terrain_02), Amal Kumar.

[Poly Haven's license](https://polyhaven.com/license): CC0 1.0 public-domain dedication.
Full source metadata, physical sizes and atlas slots are in `materials.json`.

Two 1024×1024 WebP atlases pack four 512×512 cells (`atlas` in `materials.json`):
the material inside four-pixel wrapped gutters. RGB stores diffuse colour / OpenGL
tangent normals; alpha stores roughness / ambient occlusion. Upload without
premultiplying alpha and without colour-space conversion.

These atlases are halved from the ones in MrHakan/orienteering (same author), with
RGB and alpha resampled apart. All files are served from this repository; rendering
uses no external asset API.

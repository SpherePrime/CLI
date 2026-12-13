# Surface, UV and bake workflow

Test materials on the real object under neutral light with something to reflect. Separate parts by material behavior before adding color noise. Start with these roughness ranges, then compare highlight width against the reference.

| Surface | Metallic | Roughness | Key evidence |
| --- | --- | --- | --- |
| Unglazed clay | 0 | .65–.9 | broad diffuse response, small pores |
| Glazed ceramic | 0 | .15–.32 | bright continuous highlight across curves |
| Painted steel | 0 on paint | .25–.55 | bare metal only where coating is absent |
| Brushed bare metal | 1 | .25–.5 | directional finish, reflected environment |
| Rubber | 0 | .55–.85 | subdued reflection, fine grain |

For clear glass start with transmission near one, a closed wall of real thickness and IOR around 1.5. Check renderer support. Alpha transparency alone does not reproduce refraction.

In Blender use a new material on the intended mesh, not a shared material with unrelated users. For an existing node tree trace the active output to its shader. For a new default node tree with nodes enabled:

```python
shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
shader.inputs['Base Color'].default_value = (0.04, 0.22, 0.19, 1.0)
shader.inputs['Roughness'].default_value = 0.24
shader.inputs['Metallic'].default_value = 0.0
```

These are linear values. A viewport swatch alone does not change the rendered shader. Import color images using their color profile and treat roughness, metallic, height and normal data as non-color. Route tangent normals through a normal-map node. Check channel convention if dents become bumps.

## UV and transfer

1. Place cuts behind the subject or at construction seams. For a bottle open the side at the back and separate the base. Unwrap, apply a checker and inspect the neck and rim. Straighten directional grain. Keep equal texture scale unless a close-up needs more area.
2. Pack with padding adequate for smaller mip levels. Avoid overlap for unique bakes. Check mirrored lettering and island orientation. Keep meaningful marks off seams.
3. Duplicate the detailed source. Align the low-resolution target, freeze its export triangulation on a copy and bake onto its UVs. Start with a close cage, expand locally where rays miss and separate nearby parts if colors bleed. Inspect a small trial before a large bake.
4. Save generated images, reconnect them to the export material and reopen in the destination. If detail disappears, check file paths, UV set, channel packing and whether procedural nodes needed baking. Check under a second lighting setup before final approval.

# Products and manufactured forms

Start with a dimensioned envelope and the support plane. Break the object into parts by manufacture and motion, not by arbitrary material patches. Name each large part. Block with a box for a housing, a revolved profile for round sections, a sweep for tubing, and a repeated module for vents or slats.

## Example: adjustable desk lamp

For an illustrative 450 mm tall lamp, block a 160 mm base, stem, elbow, shade and visible diffuser. Mark the pivot centers first. Draw each arm between centers, not across the whole bounding box. From the side verify the shade clears the base through its intended travel. From above verify both arms share the joint axis. Make a flared shade from a profile with an inner wall and rolled lip. Place the cable along a curve with slack near the moving elbow. Keep cable, shade and arms editable. Move each pivot and retest after adding thickness.

## Build in passes

1. Align local axes and origin before mirroring. On a fresh mesh use actual dimensions or bake object scale before width-sensitive modifiers. Join a mirrored seam only where it should be continuous. Offset repeated parts by pitch; count complete openings including the last one.
2. Cut recesses with closed cutters extending through the target. Avoid coplanar faces. Inspect the result before adding bevels. A thin shell may need thickness before the cut; test the order on a copy. Hide construction helpers from final output, retain them in the source.
3. Round edges according to manufacture. Start with a subtle two- or three-segment bevel on a molded housing, smaller on machined edges. Keep width below the narrowest neighboring gap. A moving highlight should follow the edge, not ripple across the flat face. Inspect a grazing light and the unsmoothed mesh before changing normals.
4. Model features affecting silhouette, shadow, clearance or parallax. Use a normal map for fine grooves and a decal for printed markings. Do not add a seam without a construction reason. Match wear to contact points, not every edge.

Check the model at intended viewing distance. Inspect underside and interior if visible. Verify no duplicate faces, open unintended seams, hovering feet or intersections at moving joints. Keep a modifier-based master and make a separate evaluated export copy.

# Rig for the intended motion

List the required movements and extremes before adding controls. Preserve the rest mesh and existing actions. Work on a copy if changing bind pose, bone hierarchy or transforms.

## Rigid assemblies

Place each origin on the real axis. Parent from fixed base to moving child while preserving world position. Rotate one part alone, then the chain. For a desk lamp, the shade travels with the arm but tilts around its own pin. Avoid parenting and constraining the same motion twice. Check full travel for clipping and cable stretch.

## Deforming subjects

1. Mark joints in front and side views. Create a root and a consistent bone chain, align roll, use predictable left/right names and verify local bend axes. Keep a slight bend where an inverse-kinematics chain needs a preferred direction.
2. Use forward kinematics for swinging arcs and inverse kinematics for planted contacts. Place the pole control in the intended bend plane. Sweep through extension; a knee flip usually calls for checking roll, pole placement or a perfectly straight rest pose.
3. Start with automatic weights only as a draft. Normalize, check unweighted vertices, isolate stray influences and respect the destination influence limit. Test a deep bend, twist and reach before painting small corrections. If a joint collapses, check center placement and supporting loops before adding corrective shapes.
4. Key storytelling poses first, then contacts, passing poses and timing. Check silhouettes and center of mass. Watch feet relative to a fixed ground marker. Fix sliding with stable world-space contact, not more random keys. Check interpolation for overshoot.

In Blender use `look` with frames mode at key poses and between them, then play at target frame rate. For a loop compare position and velocity across the seam; avoid exporting the identical closing frame twice. Bake unsupported constraints only on an export copy. Reimport and verify clip names, duration, root motion, scale and a demanding pose.

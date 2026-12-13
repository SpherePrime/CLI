import math
from pathlib import Path


def vessel(segments=128):
    profile = [
        (32, 0, 0), (35, 2, 0), (36, 6, 0), (39, 12, 1),
        (48, 36, 2), (50, 54, 2), (49, 66, 2), (45, 80, 2),
        (36, 96, 1.6), (27, 109, 1), (23, 120, 0), (23, 134, 0),
        (26, 141, 0), (26, 143, 0), (25, 144, 0), (23, 144, 0),
        (22, 143, 0), (22, 142, 0), (19, 135, 0), (19, 119, 0),
        (23, 107, 0), (32, 93, 0), (40, 78, 0), (44, 65, 0),
        (45, 54, 0), (43, 37, 0), (35, 14, 0), (31, 6, 0),
    ]
    vertices, faces = [], []
    for ring, (radius, height, relief) in enumerate(profile):
        start = ring * segments
        for index in range(segments):
            angle = math.tau * index / segments
            r = (radius + relief * math.cos(16 * angle)) / 1000
            vertices.append((r * math.cos(angle), r * math.sin(angle), height / 1000))
            if ring:
                a = start + index
                b = start + (index + 1) % segments
                faces.append((a - segments, b - segments, b, a))
    faces.append(tuple(reversed(range(segments))))
    faces.append(tuple(range(start, start + segments)))
    return vertices, faces


def write_obj(path):
    vertices, faces = vessel()
    with Path(path).open('x', encoding='ascii') as output:
        for x, y, z in vertices:
            output.write(f'v {x:.9f} {y:.9f} {z:.9f}\n')
        for face in faces:
            output.write('f ' + ' '.join(str(i + 1) for i in face) + '\n')


def add_to_blender():
    import bpy
    vertices, faces = vessel()
    mesh = bpy.data.meshes.new('Fluted profile')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    collection = bpy.data.collections.new('Vessel study')
    bpy.context.scene.collection.children.link(collection)
    obj = bpy.data.objects.new('Fluted vessel', mesh)
    collection.objects.link(obj)
    return obj


if __name__ == '__main__':
    import sys
    write_obj(sys.argv[1])

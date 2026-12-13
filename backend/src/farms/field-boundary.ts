import { BadRequestException } from '@nestjs/common';
import { area } from '@turf/area';
import { kinks } from '@turf/kinks';
import type { Polygon } from 'geojson';

export function measureField(value: object): { boundary: Polygon; areaHa: number } {
  const candidate = value as { type?: unknown; coordinates?: unknown };
  const rings = candidate.coordinates;
  if (candidate.type !== 'Polygon' || !Array.isArray(rings) || rings.length !== 1 || !Array.isArray(rings[0])) {
    throw new BadRequestException('Draw one closed field outline.');
  }
  const ring = rings[0] as unknown[];
  if (ring.length < 4 || ring.length > 2501 || !ring.every(point =>
    Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 85)) {
    throw new BadRequestException('Use 3 to 2500 valid map vertices for the outline.');
  }
  const vertices = ring as number[][];
  if (vertices[0][0] !== vertices.at(-1)![0] || vertices[0][1] !== vertices.at(-1)![1] ||
      new Set(vertices.slice(0, -1).map(point => point.join(','))).size !== vertices.length - 1 ||
      vertices.some((point, index) => index > 0 && Math.abs(point[0] - vertices[index - 1][0]) > 180)) {
    throw new BadRequestException('Close the outline and avoid repeated points or jumps across the date line.');
  }
  const boundary: Polygon = { type: 'Polygon', coordinates: [vertices] };
  const hectares = Math.round(area(boundary)) / 10000;
  if (!hectares || hectares > 99_999_999.9999 || kinks(boundary).features.length) {
    throw new BadRequestException('Use a field outline with a measurable area and no crossing edges.');
  }
  return { boundary, areaHa: hectares };
}

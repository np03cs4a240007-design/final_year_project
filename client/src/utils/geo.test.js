import { describe, expect, test } from 'vitest';
import { formatDistance, geolocationErrorMessage, groupByPoint, insideServiceArea, osmLink, roundForSearch } from './geo.js';

describe('formatDistance', () => {
  test('always reads as approximate and handles missing values', () => {
    expect(formatDistance(0.4)).toBe('under 1 km');
    expect(formatDistance(3.14)).toBe('about 3.1 km');
    expect(formatDistance(24.6)).toBe('about 25 km');
    expect(formatDistance(null)).toBeNull();
    expect(formatDistance(undefined)).toBeNull();
  });
});

describe('location helpers', () => {
  test('the service area matches Nepal and catches swapped coordinates', () => {
    expect(insideServiceArea(27.7, 85.3)).toBe(true);
    expect(insideServiceArea(85.3, 27.7)).toBe(false);
    expect(insideServiceArea(51.5, -0.12)).toBe(false);
  });

  test('a searcher location is rounded to about 100 m before it is sent', () => {
    expect(roundForSearch(27.712345)).toBe(27.712);
    expect(roundForSearch('85.31789')).toBe(85.318);
  });

  test('each geolocation failure has its own explanation with an alternative', () => {
    for (const code of [1, 2, 3, 'insecure', 'unsupported']) {
      expect(geolocationErrorMessage(code)).toMatch(/place|city|again/i);
    }
    expect(geolocationErrorMessage(1)).toMatch(/permission/i);
  });

  test('listings sharing an approximate point become one marker; listings without one are left out', () => {
    const point = { latitude: 27.675, longitude: 85.315, precisionKm: 0.8 };
    const groups = groupByPoint([
      { id: 1, approxLocation: point },
      { id: 2, approxLocation: { ...point } },
      { id: 3, approxLocation: { latitude: 27.695, longitude: 85.345, precisionKm: 0.8 } },
      { id: 4, approxLocation: null },
    ]);
    expect(groups.map((group) => group.items.map((item) => item.id))).toEqual([[1, 2], [3]]);
  });

  test('builds an OpenStreetMap link for an exact point', () => {
    expect(osmLink({ latitude: 27.6727, longitude: 85.3136 })).toBe('https://www.openstreetmap.org/?mlat=27.6727&mlon=85.3136#map=18/27.6727/85.3136');
  });
});

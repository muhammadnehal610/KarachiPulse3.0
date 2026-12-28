/** Where the sun is over Karachi: degrees above the horizon, and degrees clockwise from north. */
export function sun(time: number) {
  const rad = Math.PI / 180;
  const days = time / 86400000 - 10957.5;
  const g = (357.529 + 0.98560028 * days) * rad;
  const l = (280.459 + 0.98564736 * days + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const tilt = (23.439 - 0.00000036 * days) * rad;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l));
  const decline = Math.asin(Math.sin(tilt) * Math.sin(l));
  const hour = (280.46062 + 360.98564737 * days + 67.0985) * rad - ascension;
  const lat = 24.9065 * rad;
  const up = Math.asin(
    Math.sin(lat) * Math.sin(decline) + Math.cos(lat) * Math.cos(decline) * Math.cos(hour),
  );
  const round = Math.atan2(
    -Math.sin(hour),
    Math.tan(decline) * Math.cos(lat) - Math.sin(lat) * Math.cos(hour),
  );
  return { height: up / rad, bearing: (round / rad + 360) % 360 };
}

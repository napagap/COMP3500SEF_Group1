const edges = [
  ["Depot", "Kowloon Bay", 8, 4],
  ["Depot", "Kwun Tong", 18, 9],
  ["Kowloon Bay", "Kwun Tong", 6, 3],
  ["Kwun Tong", "Yau Tong", 7, 4],
  ["Kowloon Bay", "Yau Tong", 19, 10],
  ["Kowloon Bay", "Kowloon City", 12, 5],
  ["Kowloon City", "Yau Tsim Mong", 12, 5],
  ["Kowloon City", "Wong Tai Sin", 7, 3],
  ["Yau Tsim Mong", "Sham Shui Po", 8, 4],
  ["Kowloon Bay", "Eastern", 15, 7],
  ["Eastern", "Wan Chai", 10, 5],
  ["Wan Chai", "Central and Western", 9, 4],
  ["Wan Chai", "Southern", 16, 8],
  ["Kwun Tong", "Sai Kung", 14, 7],
  ["Wong Tai Sin", "Sha Tin", 15, 9],
  ["Sha Tin", "Tai Po", 15, 10],
  ["Tai Po", "North", 12, 9],
  ["Sham Shui Po", "Kwai Tsing", 12, 7],
  ["Kwai Tsing", "Tsuen Wan", 7, 4],
  ["Tsuen Wan", "Tuen Mun", 22, 16],
  ["Tuen Mun", "Yuen Long", 12, 8],
  ["North", "Yuen Long", 19, 14],
  ["Kwai Tsing", "Islands", 26, 21],
];
export function routeTo(target) {
  const queue = [{ stop: "Depot", minutes: 0, km: 0, path: ["Depot"] }],
    seen = new Set();
  while (queue.length) {
    queue.sort((a, b) => a.minutes - b.minutes || a.km - b.km);
    const here = queue.shift();
    if (here.stop === target) return here;
    if (seen.has(here.stop)) continue;
    seen.add(here.stop);
    for (const [a, b, t, k] of edges)
      if (a === here.stop)
        queue.push({
          stop: b,
          minutes: here.minutes + t,
          km: here.km + k,
          path: [...here.path, b],
        });
  }
  throw Error("Unknown destination");
}

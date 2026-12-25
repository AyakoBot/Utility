const pageSize = 1000;

export default async <T, R>(items: T[], load: (item: T) => Promise<R>): Promise<R[]> => {
 const loaded: R[] = [];

 for (let start = 0; start < items.length; start += pageSize) {
  const page = items.slice(start, start + pageSize);
  loaded.push(...(await Promise.all(page.map((item) => load(item)))));
 }

 return loaded;
};

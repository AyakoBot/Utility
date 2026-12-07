export default async (
 update: () => Promise<{ count: number }>,
 create: () => Promise<{ count: number }>,
) => {
 if ((await update()).count) return;
 if ((await create()).count) return;
 await update();
};

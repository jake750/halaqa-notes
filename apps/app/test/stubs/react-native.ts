export const Platform = { OS: 'test', select: <T>(o: { default?: T }) => o.default };
export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };

# Quickstart

## 1. Install dependencies

```bash
npm install
```

## 2. Run checks

```bash
npm test
npm run typecheck
npm run build
```

## 3. Run demos

```bash
npm run dev
npm run demo:block
npm run demo:report
```

## 4. Run CLI examples

```bash
npm run cli:route
npm run cli:block
tsx src/cli.ts examples/models.fail.json
```

The blocked and failing examples are intentional. They show how the kit behaves when requests require review or when a model catalog is malformed.

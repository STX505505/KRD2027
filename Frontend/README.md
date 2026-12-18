# New Year E-Coupon 2027 — Frontend (Direction C, mock data)
```
npm install
npm run dev
```
Mock GIDs: `G1234567`, `G7654321`. See `ECOUPON_DESIGN_SPEC.md`.

## Docker

```sh
docker build -t ecoupon-2027 .
docker run --rm -p 8080:80 ecoupon-2027
```

The container serves the frontend on port 8080 and proxies `/api` requests to
`https://keepai.seagate.com:16800` by default. Override the `VITE_*_PROXY_TARGET`
environment variables at runtime to use different API targets.

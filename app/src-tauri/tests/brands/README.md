# Dojo's sample brand bundles

Copies of `shell/deployments/dojo` and `shell/deployments/support-example` from the Dojo repository
(`satish-krishna/dojo`), without their `modules.json`. `brand.rs`'s tests load both and must accept them
unchanged, so Kata keeps reading Dojo's `brand.json`. Refresh them when Dojo's schema changes.

# Triploom desired state

Set the public environment values in deploy/production.yaml. Protect main with required review.
The release job will propose deploy/release.json with three verified ECR digests. Keep secrets in your secret store.
Before installing the Argo project and Application, replace both repository URLs and complete cluster bootstrap.
See infra/aws/README.md in the TripLoom-AI source tree. Review chart changes separately from image promotions.

    helm template triploom deploy/triploom -n triploom -f deploy/eks.yaml -f deploy/production.yaml -f deploy/release.json

To roll back, revert the promotion through a reviewed pull request. Check database compatibility first.

#!/bin/bash
set -e

aws s3 sync --cache-control max-age=86400 --delete --exclude aws.env --exclude Dockerfile --exclude README.md --exclude deploy.sh . s3://joseki.milescrawford.com/

# Deployment

Local startup and two-process deployment were executed with Node 24 on loopback. The Dockerfile is an unexecuted container definition; Docker was not installed in the validation environment.

For a development container on a machine with Docker:
```sh
docker build -t nexus-titan:0.1 .
docker volume create titan-dev-data
# Pass TITAN_KEY from private environment and bind only localhost.
docker run --rm -v titan-dev-data:/app/data -e TITAN_KEY -e TITAN_TENANT -e TITAN_USERNAME -e TITAN_PASSWORD nexus-titan:0.1 node scripts/bootstrap.mjs
docker run --rm -p 127.0.0.1:8080:8080 -v titan-dev-data:/app/data -e TITAN_KEY nexus-titan:0.1
```
A Render service can later use the Dockerfile, PORT and private environment configuration. A durable storage volume or PostgreSQL is required for genuine persistence; do not silently use ephemeral disk for production. Do not provision paid volumes, GPU, domain or AI providers without explicit permission. No production secrets, deployed application, public URL, or cloud acceptance are included. Before production: PostgreSQL RLS, administrative MFA, secure transport, rate limiting, backups, restore, tenant security review, independent acceptance and production monitoring.


# Private QA target only; original production Dockerfile prefix is unchanged.
FROM toolchain AS heading-http-qa
RUN cargo test --locked --manifest-path crates/table-service/Cargo.toml --test http --no-run \
 && mkdir /qa \
 && find /target/debug/deps -maxdepth 1 -type f -name 'http-*' -executable > /qa/test-list \
 && test "$(wc -l < /qa/test-list)" = 1 \
 && cp "$(cat /qa/test-list)" /qa/http-tests \
 && useradd --uid 10001 --create-home --shell /usr/sbin/nologin qa
ENV TABLE_NATIVE_WORKER=/target/release/pivot-native-worker
USER 10001:10001
RUN --network=none /qa/http-tests --test-threads=1

//! An error in words with what caused it: a request's top-level error
//! ("error sending request") says nothing a trader can act on; its causes
//! do ("dns error", "invalid peer certificate", "connection refused").

use std::error::Error;

/// `error` and each of its causes, joined by ": ", a cause already said by
/// the one above it left out. Pass a request error with its URL already
/// removed (`without_url`): a cause never carries one, so the text never
/// holds a signed query string.
pub fn error_chain(error: &(dyn Error + 'static)) -> String {
    let mut text = error.to_string();
    let mut cause = error.source();
    while let Some(e) = cause {
        let said = e.to_string();
        if !said.is_empty() && !text.contains(&said) {
            text.push_str(": ");
            text.push_str(&said);
        }
        cause = e.source();
    }
    text
}

#[cfg(test)]
mod tests {
    use super::error_chain;
    use std::fmt;

    #[derive(Debug)]
    struct Layer(&'static str, Option<Box<Layer>>);
    impl fmt::Display for Layer {
        fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str(self.0)
        }
    }
    impl std::error::Error for Layer {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            self.1.as_deref().map(|e| e as _)
        }
    }

    #[test]
    fn says_each_cause_once() {
        let e = Layer(
            "error sending request",
            Some(Box::new(Layer(
                "client error (Connect)",
                Some(Box::new(Layer(
                    "dns error",
                    Some(Box::new(Layer("dns error", None))),
                ))),
            ))),
        );
        assert_eq!(
            error_chain(&e),
            "error sending request: client error (Connect): dns error"
        );
    }

    #[test]
    fn an_error_without_causes_is_itself() {
        assert_eq!(error_chain(&Layer("timed out", None)), "timed out");
    }
}

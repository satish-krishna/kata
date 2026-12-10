//! Where the engineer's Jira token lives: the operating system's credential store (Credential Manager, Keychain or
//! the Secret Service), one entry per site that every Kata host on the machine shares, or `KATA_JIRA_TOKEN`, which
//! wins when set. The token is never written to a file, a run-spec, an event or a log.

use super::JiraError;

/// The environment variable that supplies the token instead of the credential store.
pub const ENV_TOKEN: &str = "KATA_JIRA_TOKEN";
/// The credential store's service name for every Kata entry.
pub const SERVICE: &str = "kata";

/// The store entry's account for `host`: `jira:https://acme.atlassian.net`.
pub fn account(host: &str) -> String {
    format!("jira:{host}")
}

/// A place tokens are kept. The real one is [`Keychain`]; tests pass their own.
pub trait Store {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, token: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// The operating system's credential store.
pub struct Keychain;

impl Store for Keychain {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(SERVICE, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn set(&self, account: &str, token: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(SERVICE, account).map_err(|e| e.to_string())?;
        entry.set_password(token).map_err(|e| e.to_string())
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(SERVICE, account).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// The token for `host`: `env` (the value of `KATA_JIRA_TOKEN`) when it is set and not empty, else the store's.
pub fn resolve(host: &str, env: Option<String>, store: &dyn Store) -> Result<String, JiraError> {
    if let Some(token) = env.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) {
        return Ok(token);
    }
    match store.get(&account(host)) {
        Ok(Some(token)) if !token.trim().is_empty() => Ok(token.trim().to_string()),
        Ok(_) => Err(JiraError::NoToken {
            host: host.to_string(),
        }),
        Err(reason) => Err(JiraError::Store(reason)),
    }
}

/// Keeps `token` for `host`, or forgets the site's token when `token` is empty.
pub fn save(host: &str, token: &str, store: &dyn Store) -> Result<(), JiraError> {
    let token = token.trim();
    let result = if token.is_empty() {
        store.delete(&account(host))
    } else {
        store.set(&account(host), token)
    };
    result.map_err(JiraError::Store)
}

/// Whether a token is kept for `host`, from the environment or the store. A store that cannot be read counts as
/// none.
pub fn has(host: &str, env: Option<String>, store: &dyn Store) -> bool {
    resolve(host, env, store).is_ok()
}

/// Reads a token a host pipes in: the first line of `input`, trimmed.
pub fn read_piped(mut input: impl std::io::Read) -> std::io::Result<String> {
    let mut text = String::new();
    input.read_to_string(&mut text)?;
    Ok(text.lines().next().unwrap_or_default().trim().to_string())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    /// A store in memory.
    #[derive(Default)]
    pub struct Memory(pub RefCell<HashMap<String, String>>);

    impl Store for Memory {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.0.borrow().get(account).cloned())
        }
        fn set(&self, account: &str, token: &str) -> Result<(), String> {
            self.0
                .borrow_mut()
                .insert(account.to_string(), token.to_string());
            Ok(())
        }
        fn delete(&self, account: &str) -> Result<(), String> {
            self.0.borrow_mut().remove(account);
            Ok(())
        }
    }

    const HOST: &str = "https://acme.atlassian.net";

    #[test]
    #[allow(non_snake_case)]
    fn the_token_comes_from_the_environment_before_the_store__2026_12_10_jira_tickets_r7_3() {
        let store = Memory::default();
        save(HOST, "from-store", &store).unwrap();
        assert_eq!(
            resolve(HOST, Some("from-env".into()), &store).unwrap(),
            "from-env"
        );
        assert_eq!(
            resolve(HOST, Some(" ".into()), &store).unwrap(),
            "from-store"
        );
        assert_eq!(resolve(HOST, None, &store).unwrap(), "from-store");
    }

    #[test]
    fn no_token_is_a_plain_error() {
        let err = resolve(HOST, None, &Memory::default()).unwrap_err();
        assert!(err
            .to_string()
            .contains("no Jira token is saved for https://acme.atlassian.net"));
        let store = Memory::default();
        save(HOST, "t", &store).unwrap();
        save(HOST, "", &store).unwrap();
        assert!(!has(HOST, None, &store));
    }

    #[test]
    #[allow(non_snake_case)]
    fn kata_changes_ticket_login_reads_the_token_from_standard_input__2026_12_10_jira_tickets_r8_2()
    {
        let store = Memory::default();
        let token = read_piped("t0k\n".as_bytes()).unwrap();
        save(HOST, &token, &store).unwrap();
        assert_eq!(
            store
                .0
                .borrow()
                .get("jira:https://acme.atlassian.net")
                .map(String::as_str),
            Some("t0k")
        );
    }
}

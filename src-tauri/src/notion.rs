use chrono::DateTime;
use keyring::Entry;
use reqwest::{Client, Method, StatusCode};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const SERVICE: &str = "DIRRTRADES";
const USER: &str = "notion-integration";
const API: &str = "https://api.notion.com/v1";
const API_VERSION: &str = "2026-12-01";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub trades: Vec<Value>,
    pub account_names: Vec<String>,
    pub created_in_notion: usize,
    pub updated_in_notion: usize,
    pub imported_from_notion: usize,
}

fn credential() -> Result<Entry, String> {
    Entry::new(SERVICE, USER).map_err(|error| error.to_string())
}

pub fn save_token(token: &str) -> Result<(), String> {
    let token = token.trim();
    if token.is_empty() {
        return Err("Enter a Notion integration token first.".into());
    }
    credential()?
        .set_password(token)
        .map_err(|error| error.to_string())
}

pub fn has_token() -> Result<bool, String> {
    match credential()?.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

pub fn clear_token() -> Result<(), String> {
    match credential()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

async fn request(
    client: &Client,
    token: &str,
    method: Method,
    path: &str,
    query: &[(String, String)],
    body: Option<&Value>,
) -> Result<Value, String> {
    for attempt in 0..4 {
        let mut builder = client
            .request(method.clone(), format!("{API}{path}"))
            .bearer_auth(token)
            .header("Notion-Version", API_VERSION)
            .header("Content-Type", "application/json");
        if !query.is_empty() {
            builder = builder.query(query);
        }
        if let Some(body) = body {
            builder = builder.json(body);
        }
        let response = builder.send().await.map_err(|error| error.to_string())?;
        let status = response.status();
        if (matches!(
            status,
            StatusCode::TOO_MANY_REQUESTS | StatusCode::SERVICE_UNAVAILABLE
        ) || status.as_u16() == 529)
            && attempt < 3
        {
            let delay = response
                .headers()
                .get("retry-after")
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.parse::<u64>().ok())
                .unwrap_or(1_u64 << attempt);
            tokio::time::sleep(Duration::from_secs(delay.min(30))).await;
            continue;
        }
        let text = response.text().await.map_err(|error| error.to_string())?;
        if !status.is_success() {
            let message = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|value| value["message"].as_str().map(str::to_owned))
                .unwrap_or(text);
            return Err(format!("Notion API ({status}): {message}"));
        }
        return serde_json::from_str(&text)
            .map_err(|error| format!("Notion returned invalid JSON: {error}"));
    }
    Err("Notion request retry limit reached.".into())
}

fn database_id(value: &str) -> Result<String, String> {
    let candidate = value
        .trim()
        .split(['?', '#'])
        .next()
        .unwrap_or_default()
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .replace('-', "");
    if candidate.len() != 32
        || !candidate
            .chars()
            .all(|character| character.is_ascii_hexdigit())
    {
        return Err("Enter a Notion database ID or its URL.".into());
    }
    Ok(candidate)
}

fn expected_properties() -> Vec<(&'static str, &'static str, Value)> {
    vec![
        ("DIRRTRADES ID", "rich_text", json!({"rich_text": {}})),
        ("Account", "rich_text", json!({"rich_text": {}})),
        ("Date", "date", json!({"date": {}})),
        ("Symbol", "rich_text", json!({"rich_text": {}})),
        ("Direction", "rich_text", json!({"rich_text": {}})),
        ("Time", "rich_text", json!({"rich_text": {}})),
        ("Entry", "number", json!({"number": {"format": "number"}})),
        ("Exit", "number", json!({"number": {"format": "number"}})),
        (
            "Quantity",
            "number",
            json!({"number": {"format": "number"}}),
        ),
        ("Fees", "number", json!({"number": {"format": "number"}})),
        ("P&L", "number", json!({"number": {"format": "number"}})),
        ("Risk", "number", json!({"number": {"format": "number"}})),
        ("Strategy", "rich_text", json!({"rich_text": {}})),
        ("Emotion", "rich_text", json!({"rich_text": {}})),
        ("Notes", "rich_text", json!({"rich_text": {}})),
        ("Rules Followed", "rich_text", json!({"rich_text": {}})),
        ("Kind", "rich_text", json!({"rich_text": {}})),
        ("Last Updated", "date", json!({"date": {}})),
    ]
}

fn add_text(properties: &mut Map<String, Value>, name: &str, value: &str) -> Result<(), String> {
    let chunks = value
        .chars()
        .collect::<Vec<_>>()
        .chunks(2_000)
        .map(|chunk| {
            let text: String = chunk.iter().collect();
            json!({"type": "text", "text": {"content": text}})
        })
        .collect::<Vec<_>>();
    if chunks.len() > 100 {
        return Err(format!("The {name} field is too long to sync to Notion."));
    }
    properties.insert(name.into(), json!({"rich_text": chunks}));
    Ok(())
}

fn add_number(properties: &mut Map<String, Value>, name: &str, value: &Value) {
    properties.insert(
        name.into(),
        json!({"number": value.as_f64().unwrap_or_default()}),
    );
}

fn trade_properties(
    trade: &Value,
    title_name: &str,
    account_name: &str,
    strategy_name: &str,
) -> Result<Value, String> {
    let mut properties = Map::new();
    let date = trade["date"].as_str().unwrap_or_default();
    let symbol = trade["symbol"].as_str().unwrap_or_default();
    let direction = trade["direction"].as_str().unwrap_or("Long");
    let kind = trade["kind"].as_str().unwrap_or("trade");
    let title = if kind == "no-trade" {
        format!("{date} · No trade")
    } else {
        format!("{date} · {symbol} {direction}")
    };
    properties.insert(
        title_name.into(),
        json!({"title": [{"type": "text", "text": {"content": title}}]}),
    );
    add_text(
        &mut properties,
        "DIRRTRADES ID",
        trade["id"].as_str().unwrap_or_default(),
    )?;
    add_text(&mut properties, "Account", account_name)?;
    properties.insert("Date".into(), json!({"date": {"start": date}}));
    add_text(&mut properties, "Symbol", symbol)?;
    add_text(&mut properties, "Direction", direction)?;
    add_text(
        &mut properties,
        "Time",
        trade["time"].as_str().unwrap_or_default(),
    )?;
    for (name, key) in [
        ("Entry", "entry"),
        ("Exit", "exit"),
        ("Quantity", "quantity"),
        ("Fees", "fees"),
        ("P&L", "pnl"),
        ("Risk", "risk"),
    ] {
        add_number(&mut properties, name, &trade[key]);
    }
    add_text(&mut properties, "Strategy", strategy_name)?;
    add_text(
        &mut properties,
        "Emotion",
        trade["emotion"].as_str().unwrap_or_default(),
    )?;
    add_text(
        &mut properties,
        "Notes",
        &strip_html(trade["notes"].as_str().unwrap_or_default()),
    )?;
    let rules = trade["followedRules"]
        .as_array()
        .map(|rules| {
            rules
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    add_text(&mut properties, "Rules Followed", &rules)?;
    add_text(&mut properties, "Kind", kind)?;
    let updated_at = trade["updatedAt"].as_str().unwrap_or_default();
    properties.insert(
        "Last Updated".into(),
        if updated_at.is_empty() {
            json!({"date": null})
        } else {
            json!({"date": {"start": updated_at}})
        },
    );
    Ok(Value::Object(properties))
}

fn strip_html(value: &str) -> String {
    let mut output = String::new();
    let mut inside_tag = false;
    for character in value.chars() {
        match character {
            '<' => inside_tag = true,
            '>' => {
                inside_tag = false;
                output.push(' ');
            }
            _ if !inside_tag => output.push(character),
            _ => {}
        }
    }
    output
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn property_text(properties: &Value, name: &str) -> String {
    let value = &properties[name];
    let items = value["rich_text"]
        .as_array()
        .or_else(|| value["title"].as_array());
    items
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    item["plain_text"]
                        .as_str()
                        .or_else(|| item["text"]["content"].as_str())
                })
                .collect::<String>()
        })
        .unwrap_or_default()
}

fn property_number(properties: &Value, name: &str) -> f64 {
    properties[name]["number"].as_f64().unwrap_or_default()
}

fn notion_trade(
    page: &Value,
    accounts_by_name: &HashMap<String, String>,
    strategies_by_name: &HashMap<String, String>,
) -> Value {
    let properties = &page["properties"];
    let page_id = page["id"].as_str().unwrap_or_default();
    let trade_id = property_text(properties, "DIRRTRADES ID");
    let account_name = property_text(properties, "Account");
    let strategy_name = property_text(properties, "Strategy");
    let account_id = accounts_by_name
        .get(&account_name.to_lowercase())
        .cloned()
        .unwrap_or_default();
    let strategy_id = strategies_by_name
        .get(&strategy_name.to_lowercase())
        .cloned()
        .unwrap_or_default();
    let last_edited = page["last_edited_time"].as_str().unwrap_or_default();
    let date = properties["Date"]["date"]["start"]
        .as_str()
        .unwrap_or_default();
    let notes = property_text(properties, "Notes");
    let notes_html = if notes.is_empty() {
        String::new()
    } else {
        format!(
            "<p>{}</p>",
            notes
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
        )
    };
    let followed_rules = property_text(properties, "Rules Followed")
        .split(',')
        .map(str::trim)
        .filter(|rule| !rule.is_empty())
        .map(str::to_owned)
        .collect::<Vec<_>>();
    json!({
        "id": if trade_id.is_empty() { page_id } else { &trade_id },
        "notionPageId": page_id,
        "updatedAt": last_edited,
        "accountId": account_id,
        "accountName": account_name,
        "kind": property_text(properties, "Kind"),
        "date": date,
        "time": property_text(properties, "Time"),
        "symbol": property_text(properties, "Symbol"),
        "direction": property_text(properties, "Direction"),
        "entry": property_number(properties, "Entry"),
        "exit": property_number(properties, "Exit"),
        "quantity": property_number(properties, "Quantity"),
        "fees": property_number(properties, "Fees"),
        "pnl": property_number(properties, "P&L"),
        "risk": property_number(properties, "Risk"),
        "strategyId": strategy_id,
        "strategyName": strategy_name,
        "followedRules": followed_rules,
        "emotion": property_text(properties, "Emotion"),
        "notes": notes_html,
    })
}

fn account_name(trade: &Value, accounts: &HashMap<String, String>) -> String {
    trade["accountId"]
        .as_str()
        .and_then(|id| accounts.get(id))
        .cloned()
        .unwrap_or_else(|| "Main account".into())
}

fn strategy_name(trade: &Value, strategies: &HashMap<String, String>) -> String {
    trade["strategyId"]
        .as_str()
        .and_then(|id| strategies.get(id))
        .cloned()
        .unwrap_or_default()
}

fn is_local_newer(local: &str, remote: &str) -> bool {
    match (
        DateTime::parse_from_rfc3339(local),
        DateTime::parse_from_rfc3339(remote),
    ) {
        (Ok(local), Ok(remote)) => local > remote,
        _ => local > remote,
    }
}

pub async fn sync(
    database_id_input: &str,
    trades: Vec<Value>,
    accounts: Vec<Value>,
    strategies: Vec<Value>,
    deleted_trade_ids: Vec<String>,
) -> Result<SyncResult, String> {
    let token = credential()?
        .get_password()
        .map_err(|_| "Save a Notion integration token before syncing.".to_string())?;
    let database_id = database_id(database_id_input)?;
    let client = Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| error.to_string())?;
    let database = request(
        &client,
        &token,
        Method::GET,
        &format!("/databases/{database_id}"),
        &[],
        None,
    )
    .await?;
    let data_sources = database["data_sources"]
        .as_array()
        .ok_or("This Notion database has no available data source.")?;
    if data_sources.len() != 1 {
        return Err("Choose a Notion database with exactly one data source.".into());
    }
    let data_source_id = data_sources[0]["id"]
        .as_str()
        .ok_or("Notion did not return a data source ID.")?
        .to_owned();
    let mut data_source = request(
        &client,
        &token,
        Method::GET,
        &format!("/data_sources/{data_source_id}"),
        &[],
        None,
    )
    .await?;
    let properties = data_source["properties"]
        .as_object()
        .ok_or("The Notion data source did not return its properties.")?;
    let title_name = properties
        .iter()
        .find_map(|(name, property)| (property["type"] == "title").then(|| name.clone()))
        .ok_or("The Notion database needs a title property.")?;
    let mut additions = Map::new();
    for (name, expected_type, schema) in expected_properties() {
        match properties.get(name) {
            Some(property) if property["type"] == expected_type => {}
            Some(_) => {
                return Err(format!(
                    "The Notion property “{name}” has the wrong type. Rename it or change its type to {expected_type}."
                ));
            }
            None => {
                additions.insert(name.into(), schema);
            }
        }
    }
    if !additions.is_empty() {
        data_source = request(
            &client,
            &token,
            Method::PATCH,
            &format!("/data_sources/{data_source_id}"),
            &[],
            Some(&json!({"properties": additions})),
        )
        .await?;
    }
    let properties = data_source["properties"]
        .as_object()
        .ok_or("Notion did not return the configured properties.")?;
    let mut query = properties
        .keys()
        .map(|name| ("filter_properties".into(), name.clone()))
        .collect::<Vec<(String, String)>>();
    query.push(("filter_properties".into(), title_name.clone()));
    let mut remote_pages = Vec::new();
    let mut cursor: Option<String> = None;
    loop {
        let body = if let Some(cursor) = &cursor {
            json!({"page_size": 100, "start_cursor": cursor, "result_type": "page"})
        } else {
            json!({"page_size": 100, "result_type": "page"})
        };
        let response = request(
            &client,
            &token,
            Method::POST,
            &format!("/data_sources/{data_source_id}/query"),
            &query,
            Some(&body),
        )
        .await?;
        if response["request_status"]["type"] == "incomplete" {
            return Err("Notion returned an incomplete result set; narrow or split the database before syncing.".into());
        }
        remote_pages.extend(
            response["results"]
                .as_array()
                .ok_or("Notion did not return database rows.")?
                .iter()
                .cloned(),
        );
        cursor = response["next_cursor"].as_str().map(str::to_owned);
        if cursor.is_none() || response["has_more"] != true {
            break;
        }
    }

    let accounts_by_id = accounts
        .iter()
        .filter_map(|account| {
            Some((
                account["id"].as_str()?.to_owned(),
                account["name"].as_str()?.to_owned(),
            ))
        })
        .collect::<HashMap<_, _>>();
    let accounts_by_name = accounts_by_id
        .iter()
        .map(|(id, name)| (name.to_lowercase(), id.clone()))
        .collect::<HashMap<_, _>>();
    let strategies_by_id = strategies
        .iter()
        .filter_map(|strategy| {
            Some((
                strategy["id"].as_str()?.to_owned(),
                strategy["name"].as_str()?.to_owned(),
            ))
        })
        .collect::<HashMap<_, _>>();
    let strategies_by_name = strategies_by_id
        .iter()
        .map(|(id, name)| (name.to_lowercase(), id.clone()))
        .collect::<HashMap<_, _>>();
    let mut remote_by_id = HashMap::new();
    for page in remote_pages {
        let id = property_text(&page["properties"], "DIRRTRADES ID");
        let id = if id.is_empty() {
            page["id"].as_str().unwrap_or_default().to_owned()
        } else {
            id
        };
        remote_by_id.insert(id, page);
    }
    let deleted = deleted_trade_ids.into_iter().collect::<HashSet<_>>();
    let mut local_ids = HashSet::new();
    let mut result_trades = Vec::new();
    let mut created_in_notion = 0;
    let mut updated_in_notion = 0;
    let mut imported_from_notion = 0;

    for trade in trades {
        let id = trade["id"].as_str().unwrap_or_default().to_owned();
        if id.is_empty() || deleted.contains(&id) {
            continue;
        }
        local_ids.insert(id.clone());
        if let Some(page) = remote_by_id.get(&id) {
            let page_id = page["id"].as_str().unwrap_or_default();
            let remote_updated = page["last_edited_time"].as_str().unwrap_or_default();
            let local_updated = trade["updatedAt"].as_str().unwrap_or_default();
            if !local_updated.is_empty() && is_local_newer(local_updated, remote_updated) {
                let properties = trade_properties(
                    &trade,
                    &title_name,
                    &account_name(&trade, &accounts_by_id),
                    &strategy_name(&trade, &strategies_by_id),
                )?;
                let updated = request(
                    &client,
                    &token,
                    Method::PATCH,
                    &format!("/pages/{page_id}"),
                    &[],
                    Some(&json!({"properties": properties})),
                )
                .await?;
                let mut local = trade;
                local["notionPageId"] = json!(page_id);
                local["updatedAt"] = updated["last_edited_time"].clone();
                result_trades.push(local);
                updated_in_notion += 1;
            } else {
                let mut remote =
                    notion_trade(page, &accounts_by_name, &strategies_by_name);
                for key in [
                    "screenshots",
                    "screenshot",
                    "mt5DealId",
                    "mt5PositionId",
                    "mt5Timestamp",
                    "importedFrom",
                ] {
                    if !trade[key].is_null() {
                        remote[key] = trade[key].clone();
                    }
                }
                if remote["updatedAt"].as_str() == Some(local_updated) {
                    remote["updatedAt"] = json!(local_updated);
                }

                result_trades.push(remote);
            }
        } else if trade["notionPageId"].as_str().is_some() {
            result_trades.push(trade);
        } else {
            let properties = trade_properties(
                &trade,
                &title_name,
                &account_name(&trade, &accounts_by_id),
                &strategy_name(&trade, &strategies_by_id),
            )?;
            let created = request(
                &client,
                &token,
                Method::POST,
                "/pages",
                &[],
                Some(&json!({
                    "parent": {"data_source_id": data_source_id},
                    "properties": properties
                })),
            )
            .await?;
            let mut local = trade;
            local["notionPageId"] = created["id"].clone();
            local["updatedAt"] = created["last_edited_time"].clone();
            result_trades.push(local);
            created_in_notion += 1;
        }
    }

    let mut account_names = HashSet::new();
    for (id, page) in &remote_by_id {
        if local_ids.contains(id) || deleted.contains(id) {
            continue;
        }
        let mut remote = notion_trade(page, &accounts_by_name, &strategies_by_name);
        let remote_id = remote["id"].as_str().unwrap_or_default().to_owned();
        if remote_id == page["id"].as_str().unwrap_or_default() {
            let properties = trade_properties(
                &remote,
                &title_name,
                remote["accountName"].as_str().unwrap_or("Main account"),
                remote["strategyName"].as_str().unwrap_or_default(),
            )?;
            let updated = request(
                &client,
                &token,
                Method::PATCH,
                &format!("/pages/{remote_id}"),
                &[],
                Some(&json!({"properties": properties})),
            )
            .await?;
            remote["updatedAt"] = updated["last_edited_time"].clone();
        }
        if let Some(name) = remote["accountName"].as_str() {
            if !name.is_empty() && !accounts_by_name.contains_key(&name.to_lowercase()) {
                account_names.insert(name.to_owned());
            }
        }
        result_trades.push(remote);
        imported_from_notion += 1;
    }
    Ok(SyncResult {
        trades: result_trades,
        account_names: account_names.into_iter().collect(),
        created_in_notion,
        updated_in_notion,
        imported_from_notion,
    })
}

#[cfg(test)]
mod tests {
    use super::{database_id, is_local_newer, strip_html};

    #[test]
    fn extracts_database_id_from_notion_url() {
        assert_eq!(
            database_id("https://www.notion.so/workspace/0123456789abcdef0123456789abcdef?v=1")
                .unwrap(),
            "0123456789abcdef0123456789abcdef"
        );
    }

    #[test]
    fn rejects_non_notion_ids() {
        assert!(database_id("not-a-database-id").is_err());
    }

    #[test]
    fn compares_iso_timestamps_by_instant_and_precision() {
        assert!(is_local_newer(
            "2026-03-01T10:00:00.250Z",
            "2026-03-01T10:00:00Z"
        ));
        assert!(!is_local_newer(
            "2026-03-01T09:00:00-05:00",
            "2026-03-01T14:00:00Z"
        ));
    }

    #[test]
    fn strips_markup_and_decodes_entities_for_notion_text() {
        assert_eq!(strip_html("<p>Gain &amp; loss</p>"), "Gain & loss");
    }
}

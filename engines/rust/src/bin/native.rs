//! CLI contract shared by every engine: `native ledger.csv bank.csv` prints one JSON line
//! (the JavaScript `JSON.stringify` shape) to stdout and `ms=<n>` (parse + match time) to stderr.
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: native ledger.csv bank.csv");
        return ExitCode::from(64);
    }
    let read = |p: &str| std::fs::read(p).map_err(|e| eprintln!("cannot read {p}: {e}"));
    let (Ok(ledger), Ok(bank)) = (read(&args[1]), read(&args[2])) else { return ExitCode::from(66) };
    let t = std::time::Instant::now();
    let outcome = recon::reconcile(&ledger, &bank, &mut |_, _, _, _, _, _| {});
    let ms = t.elapsed().as_millis();
    println!("{}", outcome.to_json());
    eprintln!("ms={ms}");
    ExitCode::SUCCESS
}

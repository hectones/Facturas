use std::slice;

const MAX_ITEMS: usize = 1000;

fn line_total_cents(quantity_hundredths: u64, unit_price_cents: u64) -> Option<i64> {
    let product = u128::from(quantity_hundredths).checked_mul(u128::from(unit_price_cents))?;
    let rounded = product.checked_add(50)? / 100;
    i64::try_from(rounded).ok()
}

fn invoice_total_cents(quantities: &[u64], unit_prices: &[u64]) -> Option<i64> {
    if quantities.len() != unit_prices.len() {
        return None;
    }

    quantities
        .iter()
        .zip(unit_prices)
        .try_fold(0_i64, |total, (quantity, unit_price)| {
            total.checked_add(line_total_cents(*quantity, *unit_price)?)
        })
}

#[no_mangle]
pub extern "C" fn calculate_invoice_line_cents(
    quantity_hundredths: u64,
    unit_price_cents: u64,
) -> i64 {
    line_total_cents(quantity_hundredths, unit_price_cents).unwrap_or(-1)
}

#[no_mangle]
pub unsafe extern "C" fn calculate_invoice_total_cents(
    quantities_pointer: *const u64,
    unit_prices_pointer: *const u64,
    count: usize,
) -> i64 {
    if count > MAX_ITEMS {
        return -1;
    }
    if count == 0 {
        return 0;
    }
    if quantities_pointer.is_null() || unit_prices_pointer.is_null() {
        return -1;
    }

    let quantities = unsafe { slice::from_raw_parts(quantities_pointer, count) };
    let unit_prices = unsafe { slice::from_raw_parts(unit_prices_pointer, count) };
    invoice_total_cents(quantities, unit_prices).unwrap_or(-1)
}

#[cfg(test)]
mod tests {
    use super::{invoice_total_cents, line_total_cents};

    #[test]
    fn rounds_line_amounts_half_up_to_cents() {
        assert_eq!(line_total_cents(50, 1), Some(1));
        assert_eq!(line_total_cents(125, 333), Some(416));
    }

    #[test]
    fn sums_rounded_lines_without_tax() {
        assert_eq!(invoice_total_cents(&[100, 250], &[101, 200]), Some(601));
    }

    #[test]
    fn rejects_totals_that_exceed_the_supported_range() {
        assert_eq!(line_total_cents(u64::MAX, u64::MAX), None);
    }
}

//! ABI boundary only. No i64 in signatures (asm.js has none) and no panic on user input (`panic = "abort"`).
pub mod api;
pub mod exec;
pub mod ir;
pub mod jql;
pub mod mutate;
pub mod rewrite;
pub mod verify;

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}

/// # Safety
/// `ptr` and `len` must come from `alloc`, or be the pointer of `engine_run` with its length + 4.
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
}

/// JSON in, JSON out (`EngineIn` / `EngineOut` in contracts.ts). Returns a pointer to `[u32 LE length][bytes]`.
///
/// # Safety
/// `ptr` and `len` must describe a live buffer from `alloc`.
#[no_mangle]
pub unsafe extern "C" fn engine_run(ptr: *const u8, len: usize) -> *mut u8 {
    let out = api::dispatch(std::slice::from_raw_parts(ptr, len));
    let mut b = Vec::with_capacity(out.len() + 4);
    b.extend_from_slice(&(out.len() as u32).to_le_bytes());
    b.extend_from_slice(&out);
    Box::into_raw(b.into_boxed_slice()) as *mut u8
}

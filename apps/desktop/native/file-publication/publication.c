/* One child owns both OS locks through the filesystem operation, even if its parent exits. */
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>
#include <stdio.h>
typedef wchar_t path_char;
typedef HANDLE file_lock;
#define INVALID_LOCK INVALID_HANDLE_VALUE
#define ENTRY wmain
static file_lock acquire(const wchar_t *path) {
    HANDLE file = CreateFileW(path, GENERIC_READ | GENERIC_WRITE,
        FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    OVERLAPPED offset = {0};
    if (file != INVALID_LOCK && !LockFileEx(file, LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, &offset)) {
        CloseHandle(file); return INVALID_LOCK;
    }
    return file;
}
static void release(file_lock lock) { CloseHandle(lock); }
static const char *install(path_char **argv) {
    if (wcscmp(argv[1],L"replace")==0)
        return ReplaceFileW(argv[2],argv[3],argv[4],0,NULL,NULL) ? "installed" : "failed";
    if (wcscmp(argv[1],L"create")!=0) return "failed";
    if (CreateHardLinkW(argv[2],argv[3],NULL)) return "installed";
    DWORD code = GetLastError();
    return (code==ERROR_ALREADY_EXISTS || code==ERROR_FILE_EXISTS) ? "collision" : "failed";
}
#else
#define _GNU_SOURCE
#include <stdio.h>
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <sys/file.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/syscall.h>
#include <linux/fs.h>
#endif
typedef char path_char;
typedef int file_lock;
#define INVALID_LOCK (-1)
#define ENTRY main
static file_lock acquire(const char *path) {
    int fd = open(path, O_CREAT | O_RDWR | O_CLOEXEC, 0600);
    if (fd >= 0 && flock(fd, LOCK_EX) < 0) { close(fd); return INVALID_LOCK; }
    return fd;
}
static void release(file_lock lock) { close(lock); }
static const char *install(path_char **argv) {
    if (strcmp(argv[1],"create")==0) {
        if (link(argv[3],argv[2])==0) return "installed";
        return errno==EEXIST ? "collision" : "failed";
    }
    if (strcmp(argv[1],"replace")!=0) return "failed";
#ifdef __APPLE__
    return renamex_np(argv[2],argv[3],RENAME_SWAP)==0 ? "installed" : "failed";
#elif defined(__linux__) && defined(SYS_renameat2)
    return syscall(SYS_renameat2,AT_FDCWD,argv[2],AT_FDCWD,argv[3],RENAME_EXCHANGE)==0 ? "installed" : "failed";
#else
    return "failed";
#endif
}
#endif

int ENTRY(int argc, path_char **argv) {
    if (argc != 7) return 2;
    file_lock path = acquire(argv[5]);
    if (path == INVALID_LOCK) return 1;
    file_lock identity = INVALID_LOCK;
    if (*argv[6]) {
        identity = acquire(argv[6]);
        if (identity == INVALID_LOCK) { release(path); return 1; }
    }
    puts("locked"); fflush(stdout);
    if (getchar() == 'P') {
        puts(install(argv)); fflush(stdout);
        while (getchar() != EOF) {}
    }
    if (identity != INVALID_LOCK) release(identity);
    release(path);
    return 0;
}

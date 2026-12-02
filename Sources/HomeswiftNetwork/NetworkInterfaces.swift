import Foundation
#if canImport(Glibc)
import Glibc
#elseif canImport(Darwin)
import Darwin
#endif

/// This machine's network interfaces.
public enum NetworkInterfaces {
    /// Every IPv4 address of an interface, with its netmask, loopback included.
    public static func ipv4() -> [(address: UInt32, netmask: UInt32)] {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return [] }
        defer { freeifaddrs(list) }
        var found: [(UInt32, UInt32)] = []
        var entry: UnsafeMutablePointer<ifaddrs>? = first
        while let current = entry {
            defer { entry = current.pointee.ifa_next }
            guard let address = current.pointee.ifa_addr, let mask = current.pointee.ifa_netmask,
                  address.pointee.sa_family == sa_family_t(AF_INET), mask.pointee.sa_family == sa_family_t(AF_INET) else { continue }
            let local = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
            let netmask = mask.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
            found.append((local, netmask))
        }
        return found
    }

    /// Every IPv4 address of an interface, with the interface's name (`en0`, `eth0`, `docker0`), loopback included.
    public static func namedIPv4() -> [(name: String, address: UInt32)] {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return [] }
        defer { freeifaddrs(list) }
        var found: [(String, UInt32)] = []
        var entry: UnsafeMutablePointer<ifaddrs>? = first
        while let current = entry {
            defer { entry = current.pointee.ifa_next }
            guard let address = current.pointee.ifa_addr, address.pointee.sa_family == sa_family_t(AF_INET) else { continue }
            let value = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
            found.append((String(cString: current.pointee.ifa_name), value))
        }
        return found
    }

    /// The names of the interfaces a container runtime or a virtual machine host makes: Docker's bridges and their
    /// ends, libvirt's, CNI's, Podman's, LXC's and macOS's for virtual machines (`bridge100`, `vmnet8`).
    static let virtualPrefixes = ["docker", "br-", "veth", "virbr", "cni", "podman", "lxc", "lxd", "vmnet", "bridge1", "utun"]

    /// The address this machine most likely has on the home network, from `addresses` (`namedIPv4()`'s): one in a private
    /// range (10/8, 172.16/12, 192.168/16) first, then any other, and last one of an interface a container runtime or a
    /// virtual machine host made (`virtualPrefixes`: docker0's 172.17.0.1 is no address a phone reaches); never loopback
    /// or link-local (169.254/16, which an interface takes when no network gave it an address). Nil when none is left.
    public static func likelyHomeAddress(_ addresses: [(name: String, address: UInt32)] = namedIPv4()) -> UInt32? {
        let octets = { (address: UInt32) in (address >> 24, (address >> 16) & 0xff) }
        let candidates = addresses.filter { entry in
            let (a, b) = octets(entry.address)
            return a != 127 && !(a == 169 && b == 254)
        }
        let rank = { (entry: (name: String, address: UInt32)) -> Int in
            if virtualPrefixes.contains(where: entry.name.hasPrefix) { return 2 }
            let (a, b) = octets(entry.address)
            return a == 10 || (a == 192 && b == 168) || (a == 172 && (16...31).contains(b)) ? 0 : 1
        }
        return candidates.enumerated().min { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }?.element.address
    }

    /// The first IPv4 address of the interface named `name` (`eth0`, `en0`); nil when it has none.
    public static func ipv4Address(ofInterface name: String) -> String? {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return nil }
        defer { freeifaddrs(list) }
        var entry: UnsafeMutablePointer<ifaddrs>? = first
        while let current = entry {
            defer { entry = current.pointee.ifa_next }
            guard let address = current.pointee.ifa_addr, address.pointee.sa_family == sa_family_t(AF_INET),
                  String(cString: current.pointee.ifa_name) == name else { continue }
            let value = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
            return IPv4Network.dotted(value)
        }
        return nil
    }
}
